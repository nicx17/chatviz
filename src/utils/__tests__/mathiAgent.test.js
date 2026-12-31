import { describe, it, expect } from 'vitest';
import {
  parseAgentActions,
  detectPendingAgentTag,
  stripAgentXml,
  matchChatByNameOrId,
  executeListChats,
  executeReadChat,
  executeSearchChats,
} from '../mathiAgent.js';

const MOCK_CHATS = [
  { id: 'c1', title: 'Rishikesh Trip', messageCount: 4, firstTs: 1700000000000, lastTs: 1700003600000 },
  { id: 'c2', title: 'Work Squad', messageCount: 3, firstTs: 1700010000000, lastTs: 1700013600000 },
  { id: 'c3', title: 'Abhiram', messageCount: 11457, censored: true },
];

const MOCK_MESSAGES = {
  c1: [
    { sender: 'Asha', content: 'Let us meet at Laxman Jhula tomorrow', timestamp: 1700000000000 },
    { sender: 'Dev', content: 'Book the rafting pass for 9am', timestamp: 1700001000000 },
    { sender: 'Asha', content: 'Bringing snacks and chai thermos', timestamp: 1700002000000 },
    { sender: 'Dev', content: 'Confirming Ganga aarti at sunset', timestamp: 1700003600000 },
  ],
  c2: [
    { sender: 'Ria', content: 'Release checklist ready', timestamp: 1700010000000 },
    { sender: 'Dev', content: 'See you after Rishikesh trip!', timestamp: 1700012000000 },
    { sender: 'Ria', content: 'Safe travels', timestamp: 1700013600000 },
  ],
};

describe('mathiAgent XML parser', () => {
  it('parses multiple self-closing and paired tags in order', () => {
    const raw = [
      '<phase title="Checking archive" />',
      '<list_chats />',
      '<read_chat name="Rishikesh Trip" from="1" to="50" />',
      '<search_chats query="rafting" chats="Rishikesh Trip, Work Squad" limit="10" />',
      '<save_summary chat="Rishikesh Trip" range="1-4">Planned rafting at 9am &amp; sunset aarti.</save_summary>',
      '<read_summaries chat="Rishikesh" />',
    ].join('\n');

    const actions = parseAgentActions(raw);
    expect(actions.map((a) => a.type)).toEqual([
      'phase',
      'list_chats',
      'read_chat',
      'search_chats',
      'save_summary',
      'read_summaries',
    ]);
    expect(actions[2]).toMatchObject({ name: 'Rishikesh Trip', from: 1, to: 50 });
    expect(actions[3]).toMatchObject({ query: 'rafting', chats: ['Rishikesh Trip', 'Work Squad'], limit: 10 });
    expect(actions[4].text).toBe('Planned rafting at 9am & sunset aarti.');
  });

  it('strips complete tags and trailing incomplete tags during streaming', () => {
    const done = 'Here is what I found.<save_summary chat="X">Hidden</save_summary> Enjoy!';
    expect(stripAgentXml(done)).toBe('Here is what I found. Enjoy!');

    const partial = 'Working on it… <read_chat name="Rishikesh';
    expect(stripAgentXml(partial, { isStreaming: true })).toBe('Working on it…');
    expect(detectPendingAgentTag(partial)).toBe('read_chat');
  });
});

describe('mathiAgent chat executors', () => {
  it('matches chats by exact, case-insensitive, or partial title', () => {
    expect(matchChatByNameOrId('rishikesh', MOCK_CHATS).chat?.id).toBe('c1');
    expect(matchChatByNameOrId('c2', MOCK_CHATS, 'c2').chat?.id).toBe('c2');
    expect(matchChatByNameOrId('nonexistent', MOCK_CHATS).chat).toBeNull();
  });

  it('lists chats and reads specified ranges while skipping censored chats cleanly', async () => {
    const listed = executeListChats(MOCK_CHATS);
    expect(listed.ok).toBe(true);
    expect(listed.resultXml).toContain('Rishikesh Trip');
    expect(listed.resultXml).toContain('LOCKED/CENSORED');

    const loader = async (id) => ({
      meta: MOCK_CHATS.find((c) => c.id === id),
      messages: MOCK_MESSAGES[id] || [],
      censored: Boolean(MOCK_CHATS.find((c) => c.id === id)?.censored),
    });

    const readSlice = await executeReadChat({
      action: { type: 'read_chat', name: 'Rishikesh Trip', from: 2, to: 3 },
      availableChats: MOCK_CHATS,
      loadChatMessages: loader,
    });
    expect(readSlice.ok).toBe(true);
    expect(readSlice.readRange).toBe('2-3');
    expect(readSlice.resultXml).toContain('rafting pass');
    expect(readSlice.resultXml).not.toContain('Ganga aarti');

    const lockedRead = await executeReadChat({
      action: { type: 'read_chat', name: 'Abhiram' },
      availableChats: MOCK_CHATS,
      loadChatMessages: loader,
    });
    expect(lockedRead.ok).toBe(true);
    expect(lockedRead.resultXml).toContain('locked="true"');
  });

  it('searches across multiple chats and notes skipped locked chats', async () => {
    const loader = async (id) => ({
      meta: MOCK_CHATS.find((c) => c.id === id),
      messages: MOCK_MESSAGES[id] || [],
      censored: Boolean(MOCK_CHATS.find((c) => c.id === id)?.censored),
    });

    const res = await executeSearchChats({
      action: { type: 'search_chats', query: 'rishikesh', chats: [], limit: 10 },
      availableChats: MOCK_CHATS,
      loadChatMessages: loader,
    });
    expect(res.ok).toBe(true);
    expect(res.resultXml).toContain('Work Squad');
    expect(res.resultXml).toContain('Skipped locked chats: Abhiram');
  });
});
