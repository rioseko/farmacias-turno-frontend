export interface Farmacia {
  id: string
  nombre: string
  direccion: string
  /** Número nacional sin prefijo internacional, o vacío si no fue informado. */
  telefono: string
  horaApertura: string
  horaCierre: string
  /** Fecha del registro en la fuente, como AAAA-MM-DD, o vacía si no viene. */
  fecha: string
  esDeTurno: boolean
}
