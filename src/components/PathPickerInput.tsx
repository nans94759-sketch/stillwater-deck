import { useState } from 'react';
import { FolderOpen, FileSearch } from 'lucide-react';
import type { SystemPickPathMode } from '../../shared/types';
import { api } from '../lib/api';
import { Button, INPUT_CLASS } from './ui';

export function PathPickerInput({
  value,
  onChange,
  mode = 'folder',
  title,
  extensions,
  placeholder,
  id,
  required,
  className = '',
  buttonLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  mode?: SystemPickPathMode;
  title?: string;
  extensions?: string[];
  placeholder?: string;
  id?: string;
  required?: boolean;
  className?: string;
  buttonLabel?: string;
}) {
  const [picking, setPicking] = useState(false);

  async function handlePick() {
    if (picking) return;
    setPicking(true);
    try {
      const res = await api.pickLocalPath({
        mode,
        title: title || (mode === 'folder' ? '选择文件夹' : '选择文件'),
        defaultPath: value || undefined,
        extensions,
      });
      if (!res.cancelled && res.path) {
        onChange(res.path);
      }
    } catch {
      // Keep manual editing usable even if native dialog fails
    } finally {
      setPicking(false);
    }
  }

  return (
    <div className={`flex items-center gap-1.5 min-w-0 ${className}`}>
      <input
        id={id}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${INPUT_CLASS} min-w-0 flex-1`}
      />
      <Button
        variant="secondary"
        size="md"
        disabled={picking}
        onClick={() => void handlePick()}
        title={mode === 'folder' ? '打开系统访达选择文件夹' : '打开系统访达选择文件'}
        className="shrink-0"
      >
        {mode === 'folder' ? (
          <FolderOpen className="h-3.5 w-3.5" />
        ) : (
          <FileSearch className="h-3.5 w-3.5" />
        )}
        <span>{picking ? '选择中...' : buttonLabel || (mode === 'folder' ? '选择' : '选文件')}</span>
      </Button>
    </div>
  );
}
