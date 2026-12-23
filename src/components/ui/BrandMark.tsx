export function BrandMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16 2.5L4.5 7.2V15.4C4.5 22.3 9.4 28.4 16 30C22.6 28.4 27.5 22.3 27.5 15.4V7.2L16 2.5Z"
        fill="#8B1A4A"
      />
      <path
        d="M16 6.8L8.2 10V15.2C8.2 20.1 11.5 24.4 16 25.8C20.5 24.4 23.8 20.1 23.8 15.2V10L16 6.8Z"
        stroke="#FAF8F6"
        strokeOpacity="0.9"
        strokeWidth="1.6"
      />
      <path
        d="M16 11.5L19.8 15.3L16 21.5L12.2 15.3L16 11.5Z"
        fill="#FAF8F6"
      />
    </svg>
  );
}
