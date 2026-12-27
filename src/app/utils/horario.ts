import { Farmacia } from '../models/farmacia'

export interface AhoraChile {
  /** AAAA-MM-DD en hora de Chile. */
  fecha: string
  minutos: number
}

/**
 * - vigente: el registro corresponde a hoy, o a un turno de ayer que aún no termina.
 * - permanente: atiende las 24 horas todo el año. El MINSAL llama "de urgencia" a estas
 *   farmacias y las publica junto a los turnos, con una fecha fija antigua.
 * - vencido: es de otra fecha. No se puede afirmar que esté de turno.
 */
export type Vigencia = 'vigente' | 'permanente' | 'vencido'

export interface Estado {
  /** null cuando los datos no permiten afirmarlo. */
  abierta: boolean | null
  detalle: string
}

const DIA = 1440

export function ahoraEnChile(date: Date): AhoraChile {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ''

  return {
    fecha: `${get('year')}-${get('month')}-${get('day')}`,
    minutos: Number(get('hour')) * 60 + Number(get('minute')),
  }
}

export function formatFecha(iso: string): string {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return ''

  return new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${iso}T12:00:00Z`)
  )
}

export function toMinutes(time: string): number | null {
  const match = time.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
  if (!match) return null

  const minutes = Number(match[1]) * 60 + Number(match[2])
  return minutes <= DIA ? minutes : null
}

function rango(f: Farmacia): { abre: number; cierra: number } | null {
  const abre = toMinutes(f.horaApertura)
  let cierra = toMinutes(f.horaCierre)
  if (abre === null || cierra === null) return null

  // La fuente usa 23:59 para decir "hasta medianoche".
  if (cierra === DIA - 1) cierra = DIA
  // Un cierre igual o anterior a la apertura ocurre al día siguiente.
  if (cierra <= abre) cierra += DIA
  return { abre, cierra }
}

export function es24Horas(f: Farmacia): boolean {
  const r = rango(f)
  return !!r && r.abre === 0 && r.cierra === DIA
}

function diaAnterior(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

export function vigencia(f: Farmacia, ahora: AhoraChile): Vigencia {
  if (!f.fecha || f.fecha === ahora.fecha) return 'vigente'
  if (es24Horas(f)) return 'permanente'

  const r = rango(f)
  const sigueAbierta = !!r && f.fecha === diaAnterior(ahora.fecha) && ahora.minutos + DIA < r.cierra
  return sigueAbierta ? 'vigente' : 'vencido'
}

function hora(minutos: number): string {
  const m = minutos % DIA
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

function hastaLas(cierra: number, manana: boolean): string {
  if (cierra % DIA === 0) return 'hasta la medianoche'
  return `hasta las ${hora(cierra)}${manana ? ' de mañana' : ''}`
}

export function estado(f: Farmacia, ahora: AhoraChile): Estado {
  if (vigencia(f, ahora) === 'vencido') {
    return { abierta: null, detalle: `Registro del ${formatFecha(f.fecha)}` }
  }

  const r = rango(f)
  if (!r) return { abierta: null, detalle: 'Horario no informado' }
  if (es24Horas(f)) return { abierta: true, detalle: 'las 24 horas' }

  const now = ahora.minutos
  const enTramoDeAyer = now + DIA < r.cierra
  // Un turno con fecha de hoy recién empieza hoy: de madrugada aún no abre.
  const vieneDeAyer = enTramoDeAyer && f.fecha !== ahora.fecha

  if (vieneDeAyer) return { abierta: true, detalle: hastaLas(r.cierra, false) }
  if (now >= r.abre && now < r.cierra) {
    return { abierta: true, detalle: hastaLas(r.cierra, r.cierra > DIA) }
  }
  if (now < r.abre) return { abierta: false, detalle: `abre a las ${hora(r.abre)}` }
  return { abierta: false, detalle: `cerró a las ${hora(r.cierra)}` }
}

/** Primero lo que sirve ahora: turno de hoy abierto, luego urgencia 24 horas, luego el resto. */
export function prioridad(f: Farmacia, ahora: AhoraChile): number {
  const v = vigencia(f, ahora)
  if (v === 'vencido') return 5
  const abierta = estado(f, ahora).abierta
  if (!f.esDeTurno) return abierta ? 6 : 7
  if (abierta) return v === 'vigente' ? 0 : 1
  return abierta === null ? 2 : estado(f, ahora).detalle.startsWith('abre') ? 3 : 4
}

export function ordenar(farmacias: Farmacia[], ahora: AhoraChile): Farmacia[] {
  return [...farmacias].sort(
    (a, b) => prioridad(a, ahora) - prioridad(b, ahora) || a.nombre.localeCompare(b.nombre, 'es')
  )
}
