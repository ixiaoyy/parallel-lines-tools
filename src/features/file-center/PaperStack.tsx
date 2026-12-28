/** 文件区的单一投放标识，不是格式菜单。 */
export function PaperStack() {
  return <svg aria-hidden="true" className="fc-art" viewBox="0 0 228 150">
    <defs>
      <linearGradient id="fc-cover" x1="0" x2="0.2" y1="0" y2="1">
        <stop stopColor="#80b6ff"/><stop offset="1" stopColor="#3179e6"/>
      </linearGradient>
      <linearGradient id="fc-photo" x1="0" x2="1" y1="1" y2="0">
        <stop stopColor="#faab71"/><stop offset="1" stopColor="#ffdc99"/>
      </linearGradient>
      <filter id="fc-shadow" x="-50%" y="-50%" width="200%" height="210%">
        <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#1c4178" floodOpacity=".16"/>
      </filter>
    </defs>
    <ellipse cx="115" cy="130" rx="79" ry="6" fill="#315792" opacity=".09"/>
    <path fill="#245db7" d="M39 55q0-7 7-7h46l11 10h78q8 0 8 9l-7 56H46Z"/>
    <g filter="url(#fc-shadow)">
      <g transform="rotate(-16 81 71)">
        <rect x="51" y="31" width="64" height="82" rx="7" fill="white"/>
        <rect x="57" y="38" width="52" height="50" rx="3" fill="url(#fc-photo)"/>
        <circle cx="72" cy="51" r="6" fill="#fff8e1"/>
        <path d="M57 72 69 59 83 72 94 63 109 76V88H57Z" fill="#f47c4c"/>
        <path d="M57 83 73 73 79 77 97 58 109 72V88H57Z" fill="#c85940"/>
      </g>
      <g transform="rotate(14 149 65)">
        <rect x="119" y="28" width="62" height="79" rx="6" fill="#fff"/>
        <rect x="125" y="35" width="50" height="11" rx="2" fill="#31a982"/>
        <path stroke="#a9decc" strokeWidth="3" d="M125 52H175M125 61H175M125 70H175M125 79H175M138 50V87M158 50V87"/>
      </g>
      <g transform="rotate(-3 114 62)">
        <path d="M83 93V18q0-5 5-5h42l16 16v64Z" fill="#fff"/>
        <path fill="#b4d5ff" d="M130 13v12q0 4 4 4h12Z"/>
        <path stroke="#5c91ec" strokeWidth="5" strokeLinecap="round" d="M94 29h22"/>
        <path stroke="#cfdef5" strokeWidth="4" strokeLinecap="round" d="M94 41h40M94 50h40M94 59h27"/>
      </g>
    </g>
    <path d="M34 73q-1-7 7-7h145q8 0 7 8l-9 48q-1 8-10 8H53q-8 0-10-8Z" fill="url(#fc-cover)"/>
    <path d="M41 67h145" stroke="#a6cfff" strokeWidth="2" strokeLinecap="round"/>
    <path d="M114 111V85m-10 10 10-10 10 10" stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
