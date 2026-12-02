/** Matiz (0-359) derivado de um endereço: a mesma conta sempre tem a mesma cor. */
export function addressHue(address = "") {
  let hash = 0;
  for (const ch of address.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) % 3600;
  return hash % 360;
}

/** Gradiente determinístico a partir de um endereço (usado em avatares e capas). */
export function addressGradient(address, angle = 135) {
  const h = addressHue(address);
  return `linear-gradient(${angle}deg, hsl(${h} 78% 62%), hsl(${(h + 55) % 360} 72% 44%))`;
}

/** Avatar circular de uma conta Ethereum. */
export default function Avatar({ address, size = 22 }) {
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, background: addressGradient(address) }}
      aria-hidden="true"
    />
  );
}
