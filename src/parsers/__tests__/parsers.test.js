import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { parseImport } from '../index.js';
import { fixEncoding, classifyInstagramContent, normalizeMediaPath } from '../instagram.js';
import { formatDateHeader, findIndexAtOrAfter, computeStats, getBubblePosition } from '../../utils/layout.js';

// ---------------------------------------------------------------------------
// Zip helper
// ---------------------------------------------------------------------------

/**
 * Rewrites a small zip as Zip64: inserts a Zip64 end-of-central-directory
 * record + locator and saturates the classic EOCD fields.
 */
function toZip64(zip) {
  const eocdAt = zip.length - 22;
  const eocd = new DataView(zip.buffer, zip.byteOffset + eocdAt, 22);
  const entries = eocd.getUint16(10, true);
  const cdSize = eocd.getUint32(12, true);
  const cdOffset = eocd.getUint32(16, true);

  const rec = new DataView(new ArrayBuffer(56));
  rec.setUint32(0, 0x06064b50, true);
  rec.setBigUint64(4, 44n, true);
  rec.setBigUint64(24, BigInt(entries), true);
  rec.setBigUint64(32, BigInt(entries), true);
  rec.setBigUint64(40, BigInt(cdSize), true);
  rec.setBigUint64(48, BigInt(cdOffset), true);

  const loc = new DataView(new ArrayBuffer(20));
  loc.setUint32(0, 0x07064b50, true);
  loc.setBigUint64(8, BigInt(eocdAt), true);
  loc.setUint32(16, 1, true);

  const tail = new Uint8Array(zip.slice(eocdAt));
  const tailView = new DataView(tail.buffer);
  tailView.setUint16(8, 0xffff, true);
  tailView.setUint16(10, 0xffff, true);
  tailView.setUint32(12, 0xffffffff, true);
  tailView.setUint32(16, 0xffffffff, true);

  return new Blob([zip.slice(0, eocdAt), rec, loc, tail]);
}

// ---------------------------------------------------------------------------
// Instagram
// ---------------------------------------------------------------------------

describe('Instagram parser', () => {
  const json = (participants, title, messages) =>
    JSON.stringify({ participants: participants.map((name) => ({ name })), title, messages });

  it('fixes mojibake', () => {
    expect(fixEncoding('Howâ\u0080\u0099s it going? ð\u009f\u0098\u0084')).toBe('How’s it going? 😄');
    expect(fixEncoding('café')).toBe('café'); // invalid as UTF-8 bytes -> untouched
  });

  it('normalizes media paths consistently', () => {
    expect(normalizeMediaPath('./your_instagram_activity\\messages/inbox/a/photos/1.jpg'))
      .toBe('your_instagram_activity/messages/inbox/a/photos/1.jpg');
    expect(normalizeMediaPath('/messages/inbox/a/photos/1.jpg'))
      .toBe('messages/inbox/a/photos/1.jpg');
  });

  it('merges multi-file threads and infers you from the title', async () => {
    const chats = await parseImport([
      { name: 'message_1.json', text: json(['Nick', 'Alex'], 'Alex', [
        { sender_name: 'Alex', timestamp_ms: 3, content: 'c' },
        { sender_name: 'Alex', timestamp_ms: 2, content: 'b' },
      ]) },
      { name: 'message_2.json', text: json(['Nick', 'Alex'], 'Alex', [
        { sender_name: 'Nick', timestamp_ms: 1, content: 'a' },
        { sender_name: 'Alex', timestamp_ms: 2, content: 'b' }, // duplicate
      ]) },
    ]);
    expect(chats).toHaveLength(1);
    expect(chats[0].messages.map((m) => m.content)).toEqual(['a', 'b', 'c']);
    // Alex sends most, but the title says Alex is the other person
    expect(chats[0].you).toBe('Nick');
    expect(chats[0].youConfident).toBe(true);
  });

  it('removes only the overlap between files, keeping real repeats', async () => {
    const long = 'x'.repeat(40);
    const chats = await parseImport([
      { name: 'message_1.json', text: json(['Nick', 'Alex'], 'Alex', [
        { sender_name: 'Alex', timestamp_ms: 5, content: 'ok' },
        { sender_name: 'Alex', timestamp_ms: 5, content: 'ok' },
        { sender_name: 'Alex', timestamp_ms: 6, content: `${long} first` },
      ]) },
      { name: 'message_2.json', text: json(['Nick', 'Alex'], 'Alex', [
        { sender_name: 'Alex', timestamp_ms: 5, content: 'ok' }, // overlaps file 1
        { sender_name: 'Alex', timestamp_ms: 6, content: `${long} second` }, // same 40-char prefix, different text
      ]) },
    ]);
    expect(chats[0].messages.map((m) => m.content)).toEqual(['ok', 'ok', `${long} first`, `${long} second`]);
    expect(chats[0].messages.every((m) => !('source' in m))).toBe(true);
  });

  it('turns reaction notifications into reaction events', async () => {
    const mojibakeLaugh = '\u00f0\u009f\u0098\u0082';
    const [chat] = await parseImport([{ name: 'message_1.json', text: json(['Nick', 'Alex'], 'Alex', [
      { sender_name: 'Alex', timestamp_ms: 1, content: 'joke' },
      { sender_name: 'Nick', timestamp_ms: 2, content: `Reacted ${mojibakeLaugh} to your message ` },
      { sender_name: 'Alex', timestamp_ms: 3, content: 'Liked a message' },
      { sender_name: 'Alex', timestamp_ms: 4, content: 'second' },
    ]) }]);

    const [, laugh, like] = chat.messages;
    expect(laugh).toMatchObject({ type: 'Reaction', reaction: '😂', content: '' });
    expect(like).toMatchObject({ type: 'Reaction', reaction: '❤️', content: '' });

    const withSent = chat.messages.map((m) => ({ ...m, isSent: m.sender === 'Nick' }));
    expect(computeStats(withSent).totalMessages).toBe(2);
    expect(getBubblePosition(chat.messages, 3)).toBe('solo');
  });

  it('drops the redundant "sent an attachment" text on shares only', () => {
    expect(classifyInstagramContent('Alex sent an attachment.', 'Alex', true)).toEqual({ type: 'Share', content: '' });
    expect(classifyInstagramContent('Alex sent an attachment.', 'Alex', false).content).toBe('Alex sent an attachment.');
    expect(classifyInstagramContent('Reacted to your message lol', 'Alex', false).type).toBeNull();
  });

  it('splits different threads, separates same-member groups, and finds the owner', async () => {
    const chats = await parseImport([
      { name: 'a.json', text: json(['Me', 'Ann', 'Bo'], 'Trip', [{ sender_name: 'Ann', timestamp_ms: 1, content: 'x' }]) },
      { name: 'b.json', text: json(['Me', 'Ann', 'Bo'], 'Work', [{ sender_name: 'Bo', timestamp_ms: 2, content: 'z' }]) },
      { name: 'c.json', text: json(['Me', 'Cy'], 'Cy', [{ sender_name: 'Cy', timestamp_ms: 3, content: 'y' }]) },
    ]);
    expect(chats).toHaveLength(3);
    expect(chats.every((c) => c.you === 'Me' && c.youConfident)).toBe(true);
    expect(new Set(chats.map((c) => c.id)).size).toBe(3);
  });

  it('infers you across a full export even if one thread omits your account', async () => {
    const chats = await parseImport([
      { name: 'm1.json', text: json(['Me', 'A'], 'A', [{ sender_name: 'A', timestamp_ms: 1, content: '1' }]) },
      { name: 'm2.json', text: json(['Me', 'B'], 'B', [{ sender_name: 'B', timestamp_ms: 2, content: '2' }]) },
      { name: 'm3.json', text: json(['Me', 'C'], 'C', [{ sender_name: 'C', timestamp_ms: 3, content: '3' }]) },
      { name: 'm4.json', text: json(['Deleted User'], 'Deleted User', [{ sender_name: 'Deleted User', timestamp_ms: 4, content: '4' }]) },
    ]);
    const withMe = chats.filter((c) => c.participants.includes('Me'));
    expect(withMe.every((c) => c.you === 'Me' && c.youConfident)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Full Instagram export zip & folder
// ---------------------------------------------------------------------------

describe('Instagram full export zip', () => {
  const photo = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
  const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
  const unrelated = new Uint8Array([9, 9, 9]);

  const makeFullZipBytes = () => {
    const alexMsg1 = strToU8(JSON.stringify({
      participants: [{ name: 'Me' }, { name: 'Alex' }],
      title: 'Alex',
      messages: [
        {
          sender_name: 'Alex',
          timestamp_ms: 2000,
          content: 'Check this out',
          photos: [{ uri: 'your_instagram_activity/messages/inbox/alex_1/photos/pic.jpg' }],
          gifs: [{ uri: 'messages/inbox/alex_1/gifs/wave.gif' }],
        },
      ],
    }));
    const alexMsg2 = strToU8(JSON.stringify({
      participants: [{ name: 'Me' }, { name: 'Alex' }],
      title: 'Alex',
      messages: [{ sender_name: 'Me', timestamp_ms: 1000, content: 'Hey!' }],
    }));
    const requestMsg = strToU8(JSON.stringify({
      participants: [{ name: 'Me' }, { name: 'Sam' }],
      title: 'Sam',
      messages: [{ sender_name: 'Sam', timestamp_ms: 3000, content: 'Yo' }],
    }));

    return zipSync({
      'your_instagram_activity/messages/inbox/alex_1/message_1.json': [alexMsg1, { level: 6 }],
      'your_instagram_activity/messages/inbox/alex_1/message_2.json': [alexMsg2, { level: 6 }],
      'your_instagram_activity/messages/inbox/alex_1/photos/pic.jpg': [photo, { level: 0 }],
      'your_instagram_activity/messages/inbox/alex_1/gifs/wave.gif': [gif, { level: 0 }],
      'your_instagram_activity/messages/message_requests/sam_2/message_1.json': [requestMsg, { level: 6 }],
      // Non-message data in a full export should be ignored
      'your_instagram_activity/likes/liked_posts.json': strToU8('{"likes_media_likes": []}'),
      'media/posts/202601/unrelated.jpg': [unrelated, { level: 0 }],
      '__MACOSX/your_instagram_activity/messages/inbox/alex_1/._message_1.json': new Uint8Array([0]),
    });
  };

  it('extracts all threads and links only referenced media', async () => {
    const zip = makeFullZipBytes();
    const chats = await parseImport([{ name: 'instagram-me-2026.zip', blob: new Blob([zip]) }]);

    expect(chats).toHaveLength(2);
    const alex = chats.find((c) => c.title === 'Alex');
    const sam = chats.find((c) => c.title === 'Sam');

    expect(alex.messages.map((m) => m.content)).toEqual(['Hey!', 'Check this out']);
    expect(alex.you).toBe('Me');
    expect(sam.messages).toHaveLength(1);
    expect(sam.media).toHaveLength(0);

    expect(alex.media.map((m) => m.name).sort()).toEqual([
      'messages/inbox/alex_1/gifs/wave.gif',
      'your_instagram_activity/messages/inbox/alex_1/photos/pic.jpg',
    ]);
    const photoMedia = alex.media.find((m) => m.name.endsWith('pic.jpg'));
    expect(new Uint8Array(await photoMedia.blob.arrayBuffer())).toEqual(photo);
    expect(photoMedia.blob.type).toBe('image/jpeg');
  });

  it('reads Zip64 full Instagram archives', async () => {
    const chats = await parseImport([
      { name: 'instagram-zip64.zip', blob: toZip64(makeFullZipBytes()) },
    ]);
    expect(chats).toHaveLength(2);
    expect(chats.find((c) => c.title === 'Alex').media).toHaveLength(2);
  });

  it('links media from an unzipped folder via relativePath', async () => {
    const chats = await parseImport([
      {
        name: 'message_1.json',
        relativePath: 'ig-export/your_instagram_activity/messages/inbox/alex_1/message_1.json',
        text: JSON.stringify({
          participants: [{ name: 'Me' }, { name: 'Alex' }],
          title: 'Alex',
          messages: [{
            sender_name: 'Alex',
            timestamp_ms: 1,
            content: '',
            photos: [{ uri: 'your_instagram_activity/messages/inbox/alex_1/photos/pic.jpg' }],
          }],
        }),
      },
      {
        name: 'pic.jpg',
        relativePath: 'ig-export/your_instagram_activity/messages/inbox/alex_1/photos/pic.jpg',
        blob: new Blob([photo], { type: 'image/jpeg' }),
      },
    ]);
    expect(chats[0].media).toHaveLength(1);
    expect(chats[0].media[0].name).toBe('your_instagram_activity/messages/inbox/alex_1/photos/pic.jpg');
  });

  it('parses an Instagram HTML export zip with threads, reactions, and media', async () => {
    const alexHtml = strToU8(`<!DOCTYPE html>
<html>
<head><title>Alex | Instagram</title></head>
<body>
  <header><h1>Alex</h1></header>
  <main role="main">
    <div class="pam _3-95 _2ph- _a6-g uiBoxWhite noborder">
      <div class="_3-95 _a6-h _a6-i">Participants: Me, Alex</div>
      <div class="_3-95 _2let"></div>
    </div>
    <div class="pam _3-95 _2ph- _a6-g uiBoxWhite noborder">
      <h2 class="_3-95 _2pim _a6-h _a6-i">Alex</h2>
      <div class="_3-95 _2let _a6-p">
        <div>
          <div></div>
          <div>Check this &#x1f602;<br/>Second line &amp; more</div>
          <div><img src="your_instagram_activity/messages/inbox/alex_1/photos/my%20pic.jpg" class="_a6_o _3-96" /></div>
          <div><video src="photos/../videos/clip.mp4" class="_a6_o _3-96" controls="1"></video></div>
          <ul class="_a6-q">
            <li><span>❤️</span><span>Me</span></li>
            <li>😂Alex</li>
          </ul>
        </div>
      </div>
      <div class="_3-94 _a6-o">Oct 02, 2024 10:16 am</div>
    </div>
    <div class="pam _3-95 _2ph- _a6-g uiBoxWhite noborder">
      <h2 class="_3-95 _2pim _a6-h _a6-i">Me</h2>
      <div class="_3-95 _2let _a6-p">
        <div>
          <div>Hey!</div>
          <div><a href="https://example.com/post">Cool post</a></div>
        </div>
      </div>
      <div class="_3-94 _a6-o">Oct 02, 2024 10:15 am</div>
    </div>
  </main>
</body>
</html>`);
    const samHtml = strToU8(`<!DOCTYPE html>
<html>
<head><title>Sam</title></head>
<body>
  <div class="pam _3-95 _2pi0 _2lej uiBoxWhite noborder">
    <div class="_3-96 _2pio _2lek _2lel">Sam</div>
    <div class="_3-96 _2let">Legacy hello</div>
    <div class="_3-94 _2lem">Oct 03, 2024, 9:05 PM</div>
  </div>
</body>
</html>`);

    const htmlZip = zipSync({
      'your_instagram_activity/messages/inbox/alex_1/message_1.html': [alexHtml, { level: 6 }],
      'your_instagram_activity/messages/inbox/alex_1/photos/my pic.jpg': [photo, { level: 0 }],
      'your_instagram_activity/messages/inbox/alex_1/videos/clip.mp4': [unrelated, { level: 0 }],
      'your_instagram_activity/messages/message_requests/sam_2/message_1.html': [samHtml, { level: 6 }],
      'your_instagram_activity/likes/liked_posts.html': strToU8('<html></html>'),
      'media/posts/unrelated.jpg': [unrelated, { level: 0 }],
    });

    const chats = await parseImport([{ name: 'instagram-html.zip', blob: new Blob([htmlZip]) }]);
    expect(chats).toHaveLength(2);

    const alex = chats.find((c) => c.title === 'Alex');
    const sam = chats.find((c) => c.title === 'Sam');
    expect(alex.you).toBe('Me');
    expect(alex.messages).toHaveLength(2);
    expect(alex.messages[0].content).toBe('Hey!');
    expect(alex.messages[0].share).toEqual({ link: 'https://example.com/post', text: 'Cool post' });
    expect(alex.messages[1].content).toBe('Check this 😂\nSecond line & more');
    expect(alex.messages[1].reactions).toEqual([
      { emoji: '❤️', actor: 'Me' },
      { emoji: '😂', actor: 'Alex' },
    ]);
    expect(alex.media.map((m) => m.name).sort()).toEqual([
      'your_instagram_activity/messages/inbox/alex_1/photos/my pic.jpg',
      'your_instagram_activity/messages/inbox/alex_1/videos/clip.mp4',
    ]);

    expect(sam.messages).toHaveLength(1);
    expect(sam.messages[0].content).toBe('Legacy hello');
    expect(sam.media).toHaveLength(0);
  });

  it('parses loose Instagram HTML files with media via relativePath', async () => {
    const html = `<html><head><title>Alex</title></head><body>
      <main>
        <section class="_a6-g">
          <h2 class="_a6-h">Alex</h2>
          <div class="_a6-p"><div><img src="photos/pic.jpg" class="_a6_o" /><script>alert(1)</script>Safe text</div></div>
          <div class="_a6-o">2 Oct 2024, 14:30</div>
        </section>
      </main>
    </body></html>`;
    const chats = await parseImport([
      {
        name: 'message_1.html',
        relativePath: 'ig-html/your_instagram_activity/messages/inbox/alex_1/message_1.html',
        text: html,
      },
      {
        name: 'pic.jpg',
        relativePath: 'ig-html/your_instagram_activity/messages/inbox/alex_1/photos/pic.jpg',
        blob: new Blob([photo], { type: 'image/jpeg' }),
      },
    ]);
    expect(chats).toHaveLength(1);
    expect(chats[0].messages[0].content).toBe('Safe text');
    expect(chats[0].media).toHaveLength(1);
    expect(chats[0].media[0].name).toBe('your_instagram_activity/messages/inbox/alex_1/photos/pic.jpg');
  });

  it('rejects a zip without Instagram messages', async () => {
    const emptyZip = zipSync({ 'notes.txt': strToU8('hello') });
    await expect(
      parseImport([{ name: 'random.zip', blob: new Blob([emptyZip]) }]),
    ).rejects.toThrow(/No Instagram messages found/);
  });

  it('rejects invalid zips and non-Instagram files', async () => {
    await expect(parseImport([{ name: 'x.zip', blob: new Blob(['not a zip']) }])).rejects.toThrow(/not a valid zip/);
    await expect(parseImport([{ name: 'notes.txt', text: 'hello world' }])).rejects.toThrow(/Instagram export/);
  });
});

// ---------------------------------------------------------------------------
// Layout helpers
// ---------------------------------------------------------------------------

describe('layout helpers', () => {
  it('labels yesterday across a month boundary', () => {
    const now = new Date(2024, 2, 1, 10, 0); // Mar 1
    expect(formatDateHeader(new Date(2024, 1, 29, 23, 0), now)).toBe('Yesterday');
    expect(formatDateHeader(new Date(2024, 2, 1, 0, 1), now)).toBe('Today');
    expect(formatDateHeader(new Date(2024, 1, 27), now)).toBe('Tuesday');
    expect(formatDateHeader(new Date(2024, 2, 5), now)).toBe('March 5');
  });

  it('finds first message at or after a time', () => {
    const msgs = [10, 20, 20, 30].map((timestamp) => ({ timestamp }));
    expect(findIndexAtOrAfter(msgs, 5)).toBe(0);
    expect(findIndexAtOrAfter(msgs, 20)).toBe(1);
    expect(findIndexAtOrAfter(msgs, 25)).toBe(3);
    expect(findIndexAtOrAfter(msgs, 99)).toBe(3);
  });
});
