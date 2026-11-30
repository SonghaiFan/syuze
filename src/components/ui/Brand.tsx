/** The 起承转合 mark (16-px cut) uses currentColor through a single shared SVG mask. */
export function BrandMark({ className = "" }: { className?: string }) {
  return <span className={`brand-mark ${className}`} aria-hidden="true" />;
}

export function BrandWordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`brand-wordmark ${className}`}>
      <BrandMark />
      <span className="brand-name" lang="en">
        syuze
      </span>
      <span className="brand-chinese" lang="zh-CN">
        叙仄
      </span>
    </span>
  );
}
