import { useState, useCallback, useRef } from 'react';
import { AlertCircle, FileArchive, FileJson, FolderOpen } from 'lucide-react';
import { Scribble, BubbleTail, TypingDots, LockDoodle, DoodleField } from './Doodles.jsx';

const INSTAGRAM_STEPS = [
  <>Instagram → <strong>Accounts Center</strong> → <strong>Your information and permissions</strong> → <strong>Export your information</strong></>,
  <>Choose <strong>Messages</strong> in either <strong>JSON</strong> or <strong>HTML</strong> format</>,
  <>Tap <strong>Choose Instagram .zip</strong> above and pick the full downloaded <code>.zip</code> file (or pick <code>message_*.json</code> / <code>message_*.html</code> files or the unzipped folder)</>,
];

/**
 * Recursively collects File objects from a DataTransferItem entry (supports
 * dragging unzipped Instagram export folders straight onto the drop zone).
 */
async function readEntry(entry, prefix = '') {
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => {
      entry.file(resolve, reject);
    });
    const relativePath = prefix ? `${prefix}/${file.name}` : file.name;
    return [{ file, relativePath }];
  }
  if (!entry.isDirectory) return [];

  const reader = entry.createReader();
  const children = [];
  let batch;
  do {
    batch = await new Promise((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    children.push(...batch);
  } while (batch.length > 0);

  const dirPath = prefix ? `${prefix}/${entry.name}` : entry.name;
  const nested = [];
  for (const child of children) {
    nested.push(...(await readEntry(child, dirPath)));
  }
  return nested;
}

async function filesFromDrop(dataTransfer) {
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((item) => item.webkitGetAsEntry?.())
    .filter(Boolean);

  if (entries.some((entry) => entry.isDirectory)) {
    const collected = [];
    for (const entry of entries) {
      const list = await readEntry(entry);
      for (const { file, relativePath } of list) {
        if (relativePath && !file.webkitRelativePath) {
          Object.defineProperty(file, 'relativePath', { value: relativePath, configurable: true });
        }
        collected.push(file);
      }
    }
    return collected;
  }

  return Array.from(dataTransfer.files || []);
}

function HowToExport() {
  return (
    <section className="home-howto" aria-labelledby="howto-heading">
      <h2 id="howto-heading" className="flex items-center gap-2 text-sm font-medium text-ig-text-secondary">
        <span className="h-2.5 w-2.5 rounded-full ig-gradient" aria-hidden="true" />
        How to export from Instagram
      </h2>
      <ol className="howto-steps" aria-label="Instagram export steps">
        {INSTAGRAM_STEPS.map((step, i) => (
          <li key={i}>
            <span className="howto-num" aria-hidden="true">{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function PromptText({ busy, dragOver }) {
  if (busy) {
    return (
      <span className="flex items-center gap-3">
        <TypingDots />
        <span className="text-sm text-ig-text-secondary">{busy}</span>
      </span>
    );
  }
  if (dragOver) return 'Let go to open your export';
  return (
    <>
      <span className="pointer-coarse:hidden">Drop your Instagram export .zip here</span>
      <span className="hidden pointer-coarse:inline">Pick your Instagram export below</span>
    </>
  );
}

/**
 * Landing screen: header, headline, a doodled chat drop target, explicit
 * file-picker buttons (full .zip, message JSON/HTML files, or unzipped folder),
 * export instructions, and (as children) the vault, re-import and library
 * panels. `compact` drops the illustration so returning users see their
 * panels sooner. Input is ignored while `busy`.
 */
export default function DropZone({ onFiles, error, busy, notice, compact, headerActions, children }) {
  const [dragOver, setDragOver] = useState(false);
  const zipInputRef = useRef(null);
  const jsonInputRef = useRef(null);
  const folderInputRef = useRef(null);

  const openZipPicker = useCallback(() => {
    if (!busy) zipInputRef.current?.click();
  }, [busy]);

  const openJsonPicker = useCallback(() => {
    if (!busy) jsonInputRef.current?.click();
  }, [busy]);

  const openFolderPicker = useCallback(() => {
    if (!busy) folderInputRef.current?.click();
  }, [busy]);

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    // Moving onto one of the bubbles inside isn't leaving
    if (e.currentTarget.contains(e.relatedTarget)) return;
    setDragOver(false);
  }, []);

  const handleDrop = useCallback(
    async (e) => {
      e.preventDefault();
      e.stopPropagation();
      setDragOver(false);
      if (busy) return;

      const files = await filesFromDrop(e.dataTransfer);
      if (files.length > 0) {
        onFiles(files);
      }
    },
    [onFiles, busy],
  );

  const handleInputChange = useCallback(
    (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length > 0) {
        onFiles(files);
      }
      // Allow re-selecting the same file later
      e.target.value = '';
    },
    [onFiles],
  );

  return (
    <div className="home relative flex min-h-full flex-col">
      <DoodleField />

      {/* Above <main>: the theme picker's popover opens down over it */}
      <header className="relative z-20 mx-auto flex w-full max-w-md items-center justify-between px-4 pt-3 sm:px-6 sm:pt-5 lg:max-w-5xl">
        <div className="flex items-center gap-2.5">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="36" height="36" className="h-9 w-9 rounded-[10px]" />
          <span className="truncate font-display text-base font-bold tracking-tight text-ig-text-primary sm:text-xl">THE_RISHIKESH_FILES</span>
        </div>
        {headerActions}
      </header>

      {/* Centred vertically when there's room (large screens) */}
      <main className="relative z-10 flex flex-1 items-center">
        <div className="home-grid mx-auto w-full max-w-md px-4 pb-14 pt-8 sm:px-6 lg:max-w-5xl lg:py-12">
          <div className="home-head">
            <h1 className="home-title font-display">Your chats,<br /> back in<br /> bubbles.</h1>
            <p className="mt-4 text-ig-text-secondary">Drop in your full Instagram export .zip (JSON or HTML), message files, or a compiled THE_RISHIKESH_FILES .json file.</p>
          </div>

          <div className="home-drop flex flex-col gap-4">
            {/* Clicking the drop box opens the .zip picker; explicit buttons below cover all modes */}
            <div
              className={`chat-drop ${dragOver ? 'is-dragging' : ''} ${busy ? 'cursor-progress' : 'cursor-pointer'}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={openZipPicker}
              id="dropzone"
            >
              {!compact && (
                <>
                  <div className="doodle-bubble doodle-in w-[74%]" style={{ '--i': 0 }}>
                    <BubbleTail />
                    <Scribble lines={[0.94, 0.58]} />
                  </div>
                  <div className="doodle-bubble doodle-out w-[60%]" style={{ '--i': 1 }}>
                    <BubbleTail />
                    <Scribble lines={[0.9, 0.66]} seed={2} />
                  </div>
                  <div className="doodle-bubble doodle-in w-[46%]" style={{ '--i': 2 }}>
                    <BubbleTail />
                    <Scribble lines={[0.82]} seed={1} />
                  </div>
                </>
              )}

              <div className="doodle-bubble doodle-in doodle-prompt" style={{ '--i': compact ? 0 : 3 }}>
                <BubbleTail />
                <p aria-live="polite">
                  <PromptText busy={busy} dragOver={dragOver} />
                </p>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openZipPicker();
                }}
                disabled={!!busy}
                className="doodle-bubble doodle-out doodle-send gap-2"
                style={{ '--i': compact ? 1 : 4 }}
                id="btn-choose-zip"
              >
                <BubbleTail />
                <FileArchive size={18} aria-hidden="true" />
                Choose Instagram .zip
              </button>
            </div>

            {/* Clear file-picker actions for every export format */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={openJsonPicker}
                disabled={!!busy}
                className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-ig-border-light bg-ig-surface px-4 py-2.5 text-sm font-medium text-ig-text-primary transition-colors hover:border-accent hover:bg-ig-surface-hover disabled:cursor-progress disabled:opacity-55"
                id="btn-choose-json"
              >
                <FileJson size={17} className="shrink-0 text-accent" aria-hidden="true" />
                Choose JSON / HTML
              </button>
              <button
                type="button"
                onClick={openFolderPicker}
                disabled={!!busy}
                className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-ig-border-light bg-ig-surface px-4 py-2.5 text-sm font-medium text-ig-text-primary transition-colors hover:border-accent hover:bg-ig-surface-hover disabled:cursor-progress disabled:opacity-55"
                id="btn-choose-folder"
              >
                <FolderOpen size={17} className="shrink-0 text-accent" aria-hidden="true" />
                Choose folder
              </button>
            </div>

            <input
              ref={zipInputRef}
              type="file"
              accept=".zip,application/zip,application/x-zip-compressed"
              className="hidden"
              onChange={handleInputChange}
              id="file-input-zip"
              aria-label="Choose Instagram export zip file"
            />
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,.html,.htm,application/json,text/html"
              multiple
              className="hidden"
              onChange={handleInputChange}
              id="file-input-json"
              aria-label="Choose Instagram message JSON or HTML files"
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={handleInputChange}
              id="file-input-folder"
              aria-label="Choose unzipped Instagram export folder"
            />

            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-danger-border bg-danger-bg px-4 py-3 text-sm text-danger animate-fade-in" role="alert">
                <AlertCircle size={18} className="shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div className="flex items-center gap-2 rounded-xl border border-warn-border bg-warn-bg px-4 py-3 text-sm text-warn animate-fade-in" role="status">
                <AlertCircle size={18} className="shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {children}
          </div>

          <p className="home-privacy flex items-center gap-2.5 text-sm text-ig-text-secondary">
            <LockDoodle className="h-6 w-6 shrink-0 text-accent" />
            Stays in this browser. Nothing is uploaded.
          </p>

          <HowToExport />
        </div>
      </main>
    </div>
  );
}
