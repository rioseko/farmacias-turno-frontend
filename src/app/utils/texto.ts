export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

// La fuente publica en mayúsculas y sin tildes. Solo se corrigen palabras inequívocas.
const TILDES: Record<string, string> = {
  bolivar: 'Bolívar',
  buhler: 'Bühler',
  caupolican: 'Caupolicán',
  ines: 'Inés',
  leon: 'León',
  martin: 'Martín',
  rodriguez: 'Rodríguez',
  suarez: 'Suárez',
}
const MINUSCULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e'])

export function capitalizar(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((word, index) => {
      // Códigos como L-377, con guion que no se corta entre líneas.
      if (/\d/.test(word)) return word.toUpperCase().replace(/-/g, '\u2011')
      const lower = word.toLocaleLowerCase('es')
      if (index > 0 && MINUSCULAS.has(lower)) return lower
      if (TILDES[lower]) return TILDES[lower]
      return lower.replace(/(^|[^\p{L}])(\p{L})/gu, (_, prev, letter) => prev + letter.toLocaleUpperCase('es'))
    })
    .join(' ')
}

export interface Direccion {
  tipo: string
  calle: string
  numero: string
  resto: string
}

/** Separa "Avenida San Martín 0831 local 2" para componer la placa. */
export function separarDireccion(value: string): Direccion {
  const match = value.match(
    /^(?:(avenida|avda\.?|av\.?|calle|pasaje|pje\.?|camino)\s+)?(\D+?)\s*,?\s+(?:n[°ºª.]*\s*)?(\d[\w\u2011-]*)(?:[\s,]+(.+))?$/iu
  )
  if (!match) return { tipo: '', calle: value, numero: '', resto: '' }

  const tipo = match[1] ?? ''
  return {
    tipo: /^av/i.test(tipo) ? 'Avenida' : /^p/i.test(tipo) ? 'Pasaje' : tipo,
    calle: match[2],
    numero: match[3],
    resto: match[4] ?? '',
  }
}

/**
 * Deja el número nacional de 9 dígitos. La fuente publica muchos fijos de Temuco sin el código
 * de área (45), y así no se pueden marcar desde un celular. Si no calza, se conserva tal cual.
 */
export function normalizarTelefono(value: unknown): string {
  let digits = String(value ?? '').replace(/\D/g, '')
  if (digits.startsWith('56') && digits.length > 7) digits = digits.slice(2)
  digits = digits.replace(/^0+/, '')

  if (digits.length === 7 && digits.startsWith('2')) return `45${digits}`
  return digits.length >= 6 ? digits : ''
}

export function telefonoVisible(value: string): string {
  if (value.length !== 9) return value
  return value.startsWith('9')
    ? `9 ${value.slice(1, 5)} ${value.slice(5)}`
    : `${value.slice(0, 2)} ${value.slice(2, 5)} ${value.slice(5)}`
}

export function telefonoHref(value: string): string {
  return value.length === 9 ? `tel:+56${value}` : `tel:${value}`
}
