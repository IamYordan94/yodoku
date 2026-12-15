// Switch.tsx — the on/off switch used in Settings and on the reminder card.

type Props = {
  on: boolean;
  onChange: (next: boolean) => void;
  /** What the switch is for. Read out by screen readers. */
  label: string;
  disabled?: boolean;
};

export default function Switch({ on, onChange, label, disabled = false }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      disabled={disabled}
      className="yk-hit"
      style={{
        position: 'relative',
        width: '58px',
        height: '30px',
        flexShrink: 0,
        borderRadius: '999px',
        border: '2.5px solid var(--yodoku-ink)',
        background: on ? 'var(--yodoku-lime)' : 'var(--yodoku-bg)',
        boxShadow: '3px 3px 0 var(--yodoku-ink)',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        padding: 0,
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: '2px',
          left: on ? '29px' : '2px',
          width: '21px',
          height: '21px',
          borderRadius: '50%',
          background: 'var(--yodoku-ink)',
          transition: 'left 0.16s ease',
        }}
      />
    </button>
  );
}
