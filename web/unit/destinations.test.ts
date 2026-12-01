import { describe, expect, it } from 'vitest'
import { deliveryCityLabel, findDeliveryCities, getDeliveryCity } from '../src/location/cityDirectory'
import { cityLabel, cityOptions, resolveDestination } from '../src/location/destinations'

describe('delivery city directory', () => {
  it.each([
    [' МСК ', 'Москва'], ['питер', 'Санкт-Петербург'], ['санкт–петербург', 'Санкт-Петербург'],
    ['екб', 'Екатеринбург'], ['ОРЕЛ', 'Орёл'],
  ])('ranks the matching city first for %s', (query, expected) => {
    expect(findDeliveryCities(query)[0]?.name).toBe(expected)
  })

  it('distinguishes names shared by regions throughout search, selection and URL parsing', () => {
    const cities = findDeliveryCities('Кировск').filter(city => city.name === 'Кировск')
    const leningrad = cities.find(city => city.region === 'Ленинградская область')!
    expect(cities.length).toBeGreaterThan(1)
    expect(new Set(cities.map(deliveryCityLabel)).size).toBe(cities.length)
    expect(findDeliveryCities('Ленинградская Кировск')).toContainEqual(leningrad)
    expect(getDeliveryCity('Кировск')).toBeUndefined()
    expect(resolveDestination('Кировск')).toBe('')
    expect(resolveDestination(leningrad.id)).toBe(leningrad.id)
    expect(cityLabel(leningrad.id)).toBe('Кировск, Ленинградская область')
    expect(cityOptions(leningrad.id, 'moscow', leningrad.id).filter(option => option.value === leningrad.id))
      .toEqual([{ value: leningrad.id, label: 'Кировск, Ленинградская область' }])
  })

  it('keeps nationwide and empty filters separate from city choices', () => {
    expect(resolveDestination(' Россия ')).toBe('RU')
    expect(cityLabel('')).toBe('Все направления')
    expect(findDeliveryCities('  ').map(city => city.id)).toContain('kazan')
    expect(findDeliveryCities('!?')).toEqual([])
    expect(findDeliveryCities('город-которого-нет')).toEqual([])
    expect(findDeliveryCities('а')).toHaveLength(30)
  })
})
