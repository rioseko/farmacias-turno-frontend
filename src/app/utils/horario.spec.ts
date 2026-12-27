import { Farmacia } from '../models/farmacia'
import { mapFarmacias, normalizarFecha } from '../services/farmacias.service'
import { ahoraEnChile, estado, ordenar, vigencia } from './horario'
import { capitalizar, normalizarTelefono, separarDireccion, telefonoHref } from './texto'

const HOY = '2030-03-10'
const f = (abre: string, cierra: string, fecha = HOY, extra: Partial<Farmacia> = {}): Farmacia => ({
  id: 'x', nombre: 'Farmacia Ficticia', direccion: 'Calle Ejemplo 1', telefono: '', horaApertura: abre,
  horaCierre: cierra, fecha, esDeTurno: true, ...extra,
})
const a = (hora: string) => ({ fecha: HOY, minutos: Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3)) })

describe('estado', () => {
  it.each([
    ['09:00:00', '21:00:00', HOY, '08:59', false, 'abre a las 09:00'],
    ['09:00:00', '21:00:00', HOY, '20:59', true, 'hasta las 21:00'],
    ['09:00:00', '21:00:00', HOY, '21:00', false, 'cerró a las 21:00'],
    ['09:00:00', '08:59:00', HOY, '22:00', true, 'hasta las 08:59 de mañana'],
    ['09:00:00', '08:59:00', HOY, '03:00', false, 'abre a las 09:00'],
    ['09:00:00', '08:59:00', '2030-03-09', '03:00', true, 'hasta las 08:59'],
    ['09:00:00', '01:00:00', '2030-03-09', '02:00', null, 'Registro del 9 de marzo'],
    ['08:00:00', '23:59:00', HOY, '23:59', true, 'hasta la medianoche'],
    ['09:00:00', '00:00:00', HOY, '23:00', true, 'hasta la medianoche'],
    ['00:00:00', '23:59:00', '2029-07-01', '04:00', true, 'las 24 horas'],
    ['00:00:00', '00:00:00', HOY, '04:00', true, 'las 24 horas'],
    ['', '', HOY, '12:00', null, 'Horario no informado'],
  ])('%s a %s con fecha %s, a las %s', (abre, cierra, fecha, hora, abierta, detalle) => {
    expect(estado(f(abre, cierra, fecha), a(hora))).toEqual({ abierta, detalle })
  })

  it('usa la hora de Chile', () => {
    expect(ahoraEnChile(new Date('2030-07-01T02:30:00Z'))).toEqual({ fecha: '2030-06-30', minutos: 22 * 60 + 30 })
  })
})

describe('ordenar', () => {
  const turno = f('09:00:00', '21:00:00', HOY, { id: 'turno' })
  const urgencia = f('00:00:00', '23:59:00', '2029-07-01', { id: 'urgencia' })

  it('pone primero el turno de hoy mientras atiende y la de urgencia cuando cierra', () => {
    expect(ordenar([urgencia, turno], a('12:00'))[0].id).toBe('turno')
    expect(ordenar([urgencia, turno], a('23:00'))[0].id).toBe('urgencia')
    expect(vigencia(urgencia, a('12:00'))).toBe('permanente')
  })
})

describe('datos de la fuente', () => {
  it('trata una respuesta inválida como error y no como cero farmacias', () => {
    expect(() => mapFarmacias({ error: 'x' }, true)).toThrow()
    expect(() => mapFarmacias([], true)).toThrow()
    expect(mapFarmacias([{ comuna_nombre: 'OTRA' }], true)).toEqual([])
  })

  it('normaliza fechas, teléfonos y textos', () => {
    expect(normalizarFecha('27-12-26')).toBe('2026-12-27')
    expect(normalizarTelefono('2000000')).toBe('452000000')
    expect(normalizarTelefono('+562000000')).toBe('452000000')
    expect(normalizarTelefono('+56452000000')).toBe('452000000')
    expect(normalizarTelefono('+560')).toBe('')
    expect(telefonoHref('452000000')).toBe('tel:+56452000000')
    expect(capitalizar('DR. EJEMPLO  DE LA CALLE L-1')).toBe('Dr. Ejemplo de la Calle L\u20111')
  })

  it.each([
    ['Avenida San Martín 0831', 'Avenida', 'San Martín', '0831', ''],
    ['Portales N° 776', '', 'Portales', '776', ''],
    ['Av. Ejemplo 12 Local 3', 'Avenida', 'Ejemplo', '12', 'Local 3'],
    ['Camino Sin Número', '', 'Camino Sin Número', '', ''],
  ])('separa %s', (texto, tipo, calle, numero, resto) => {
    expect(separarDireccion(texto)).toEqual({ tipo, calle, numero, resto })
  })
})
