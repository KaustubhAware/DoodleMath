export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" role="img" aria-label="DoodleMath mark" fill="none">
      <path d="M6 21.5c3.2-8.1 4.7-11.8 7-11.8 3.2 0 2.5 12.6 5.7 12.6 2.1 0 3.9-4.1 7.3-10.1" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M23.6 7.3h4.1v4.1" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="25.5" cy="6.4" r="1.25" fill="currentColor" />
    </svg>
  );
}

export function Brand({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  return (
    <span className={`brand-lockup ${className}`}>
      <BrandMark className="brand-mark-svg" />
      {!compact && <span className="brand-word">DoodleMath</span>}
    </span>
  );
}
