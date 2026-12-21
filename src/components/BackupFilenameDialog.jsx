import React, { useEffect, useState } from 'react';
import ConfirmDialog from './ConfirmDialog';
import { normalizeBackupFilename } from '../crypto/seedSession';

export default function BackupFilenameDialog({ open, defaultFilename, onChoose, onCancel }) {
  const [name, setName] = useState('');
  useEffect(() => { if (open) setName(String(defaultFilename || 'quantumsafe-backup').replace(/\.json$/i, '')); }, [open, defaultFilename]);
  const finalName = normalizeBackupFilename(name, defaultFilename);
  const submit = (event) => { event?.preventDefault(); onChoose(finalName); };
  return <ConfirmDialog id="backup-filename-dialog" open={open} title="Name your backup" confirmLabel="Download JSON"
    summary="Choose a name for your encrypted backup file." onConfirm={() => submit()} onCancel={onCancel}>
    <form onSubmit={submit}>
      <label className="field" htmlFor="backup-filename">File name</label>
      <div className="backup-filename-input">
        <input id="backup-filename" className="input" value={name} autoFocus autoComplete="off" spellCheck={false} onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value.replace(/\.json$/i, ''))} />
        <span aria-hidden="true">.json</span>
      </div>
      <p className="text-muted text-sm" aria-live="polite">Download as <strong style={{ overflowWrap: 'anywhere' }}>{finalName}</strong></p>
    </form>
  </ConfirmDialog>;
}
