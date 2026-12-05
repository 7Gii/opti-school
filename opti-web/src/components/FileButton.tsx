import { useId } from 'react';

interface FileButtonProps {
  label: string;
  accept: string;
  disabled?: boolean;
  /** Id of the help said with the button. */
  describedBy?: string;
  onFile: (file: File) => void;
}

/**
 * Choice of one file through a button of the app: the native input, whose "Choose file" and
 * "No file chosen" follow the language of the browser and not the one of the app, stays hidden.
 */
export function FileButton({ label, accept, disabled, describedBy, onFile }: FileButtonProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={`inline-flex w-fit items-center rounded-full border-[1.5px] border-input-border bg-surface px-3.5 py-1.5 text-sm font-medium text-fg focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-surface-2'}`}
    >
      {label}
      <input
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        aria-describedby={describedBy}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          // The same file can be chosen again after a refusal.
          event.target.value = '';
        }}
      />
    </label>
  );
}
