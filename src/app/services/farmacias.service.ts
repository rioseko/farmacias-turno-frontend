import { Injectable, inject } from '@angular/core'
import { HttpClient, HttpParams } from '@angular/common/http'
import { firstValueFrom } from 'rxjs'
import { map, timeout } from 'rxjs/operators'
import { environment } from '../../environments/environment'
import { Farmacia } from '../models/farmacia'
import { capitalizar, normalizarTelefono, normalizeText, separarDireccion } from '../utils/texto'

export interface FarmaciaApiResponse {
  fecha?: string
  local_id?: string
  local_nombre?: string
  comuna_nombre?: string
  local_direccion?: string
  funcionamiento_hora_apertura?: string
  funcionamiento_hora_cierre?: string
  local_telefono?: string
}

export type Coordenadas = { lat: number; lng: number }

const TEMUCO = { west: -72.72, north: -38.66, east: -72.5, south: -38.82 }

export function mapFarmacias(data: unknown, esDeTurno: boolean): Farmacia[] {
  // Un cuerpo inesperado es un fallo de la fuente, no "cero farmacias".
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('Respuesta inesperada del MINSAL')
  }

  return (data as FarmaciaApiResponse[])
    .filter((item) => normalizeText(item.comuna_nombre ?? '') === 'temuco')
    .map((item) => {
      const nombre = capitalizar(item.local_nombre ?? '') || 'Farmacia sin nombre informado'
      const direccion = capitalizar(item.local_direccion ?? '')

      return {
        id: String(item.local_id || `${nombre}-${direccion}`),
        nombre,
        direccion,
        telefono: normalizarTelefono(item.local_telefono),
        horaApertura: (item.funcionamiento_hora_apertura ?? '').trim(),
        horaCierre: (item.funcionamiento_hora_cierre ?? '').trim(),
        fecha: normalizarFecha(item.fecha),
        esDeTurno,
      }
    })
}

/** Los turnos vienen como 2026-12-27 y los locales como 27-12-26. */
export function normalizarFecha(value: string | undefined): string {
  const text = (value ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const match = text.match(/^(\d{2})-(\d{2})-(\d{2}|\d{4})$/)
  return match ? `${match[3].length === 2 ? '20' : ''}${match[3]}-${match[2]}-${match[1]}` : ''
}

function coordenadasEnTemuco(rawLat: unknown, rawLng: unknown): Coordenadas | null {
  const parse = (value: unknown) => Number.parseFloat(String(value ?? '').trim().replace(',', '.'))
  const lat = parse(rawLat)
  const lng = parse(rawLng)
  const dentro =
    lat >= TEMUCO.south && lat <= TEMUCO.north && lng >= TEMUCO.west && lng <= TEMUCO.east

  return dentro ? { lat, lng } : null
}

@Injectable({ providedIn: 'root' })
export class FarmaciasService {
  private readonly http = inject(HttpClient)
  private readonly cachePrefix = 'farmacias-turno:direccion:temuco:'
  private readonly ubicaciones = new Map<string, Promise<Coordenadas | null>>()
  private cola: Promise<unknown> = Promise.resolve()

  getTurnos(): Promise<Farmacia[]> {
    return this.fetch(environment.apiTurnosUrl, true)
  }

  getLocales(): Promise<Farmacia[]> {
    return this.fetch(environment.apiLocalesUrl, false)
  }

  /**
   * Ubica la dirección escrita con OpenStreetMap. No se usan las coordenadas del MINSAL: hay
   * registros a varias cuadras de su dirección. Sin una coincidencia exacta devuelve null,
   * porque es mejor no mostrar el pin que mostrarlo en otro lugar.
   */
  ubicar(direccion: string): Promise<Coordenadas | null> {
    const { tipo, calle, numero } = separarDireccion(direccion)
    if (!numero) return Promise.resolve(null)

    const query = `${tipo} ${calle} ${numero}, Temuco, Chile`.trim().replace(/\u2011/g, '-')
    let ubicacion = this.ubicaciones.get(query)
    if (!ubicacion) {
      ubicacion = this.leerCache(query) ?? this.encolar(query)
      this.ubicaciones.set(query, ubicacion)
    }
    return ubicacion
  }

  private fetch(url: string, esDeTurno: boolean): Promise<Farmacia[]> {
    return firstValueFrom(
      this.http.get<unknown>(`${url}?t=${Date.now()}`).pipe(
        timeout(20000),
        map((data) => mapFarmacias(data, esDeTurno))
      )
    )
  }

  private leerCache(query: string): Promise<Coordenadas> | null {
    try {
      const cached = JSON.parse(localStorage.getItem(this.cachePrefix + query) ?? 'null')
      const coords = coordenadasEnTemuco(cached?.lat, cached?.lng)
      return coords && Promise.resolve(coords)
    } catch {
      return null
    }
  }

  /** De a una y separadas: Nominatim admite como máximo una consulta por segundo. */
  private encolar(query: string): Promise<Coordenadas | null> {
    const consulta = this.cola.then(() => this.geocode(query))
    this.cola = consulta.then(() => new Promise((resolve) => setTimeout(resolve, 1100)))
    return consulta
  }

  private async geocode(query: string): Promise<Coordenadas | null> {
    try {
      const params = new HttpParams({
        fromObject: {
          q: query,
          format: 'jsonv2',
          limit: '1',
          addressdetails: '1',
          countrycodes: 'cl',
          bounded: '1',
          viewbox: `${TEMUCO.west},${TEMUCO.north},${TEMUCO.east},${TEMUCO.south}`,
        },
      })
      const [first] = await firstValueFrom(
        this.http
          .get<Array<{ lat: string; lon: string; address?: { house_number?: string } }>>(
            'https://nominatim.openstreetmap.org/search',
            { params }
          )
          .pipe(timeout(8000))
      )
      // Sin número, el resultado es solo la calle y el pin quedaría en cualquier parte de ella.
      if (!first?.address?.house_number) return null

      const coords = coordenadasEnTemuco(first.lat, first.lon)
      if (coords) this.guardarCache(query, coords)
      return coords
    } catch {
      this.ubicaciones.delete(query)
      return null
    }
  }

  private guardarCache(query: string, coords: Coordenadas): void {
    try {
      localStorage.setItem(this.cachePrefix + query, JSON.stringify(coords))
    } catch {}
  }
}
