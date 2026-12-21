// Symbole GED-APP 2027 : document validé (coche rouge) sur carré marine.
// Même dessin que le favicon, les icônes de l'application et les goodies.
const GedMark = ({ size = 26, title }) => (
  <svg width={size} height={size} viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"
    role={title ? 'img' : undefined} aria-hidden={title ? undefined : 'true'} aria-label={title}>
    <rect width="120" height="120" rx="30" fill="#1B3A6B" />
    <path d="M34 18 H72 L90 36 V102 H34 Z" fill="#FFFFFF" />
    <path d="M72 18 V36 H90 Z" fill="#C9D6EA" />
    <path d="M44 44 H64 M44 56 H76" stroke="#C9D6EA" strokeWidth="5" strokeLinecap="round" />
    <path d="M45 79 L57 90 L80 66" fill="none" stroke="#E63B2E" strokeWidth="9"
      strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export default GedMark;
