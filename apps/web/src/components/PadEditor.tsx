export interface PadEditorProps {
  readonly padPath: string;
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
}

export function PadEditor({ padPath, value, onChange }: PadEditorProps) {
  return (
    <textarea
      id="pad-editor"
      className="pad-editor"
      aria-label={`Pad editor for ${padPath}`}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      placeholder="Start typing... Autosave and multi-tab sync arrive in M2/M3."
    />
  );
}
