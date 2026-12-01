import type { Candidate } from './purchaseApi'
import { cityLabel } from '../location/destinations'
import { rub, unitLabel, type SearchContext } from '../offers/model'

const quantityFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 })

function destinationName(destination: string) {
  return destination ? cityLabel(destination) : ''
}

function amount(context: SearchContext) {
  return context.quantity && context.unit ? quantityFormat.format(context.quantity) + ' ' + unitLabel(context.unit) : ''
}

export function contextSummary(context: SearchContext) {
  return [context.query, amount(context), destinationName(context.destination)].filter(Boolean).join(' · ')
}

export function requestText(context: SearchContext, { offer, supplier }: Candidate) {
  const city = destinationName(context.destination)
  const quantity = amount(context)
  const lines = [
    'Добрый день!',
    'Просим подготовить коммерческое предложение на товар «' + offer.name + '»' + (quantity ? ' на партию ' + quantity : '') + '.',
  ]
  if (offer.quote) {
    lines.push('По опубликованной цене стоимость товара составляет ' + rub(offer.quote.totalKopecks) + ' без доставки. Подтвердите, пожалуйста, актуальную цену партии и срок действия предложения.')
  } else {
    if (offer.quoteReason) lines.push('При расчёте по вашему прайсу получили такое условие: «' + offer.quoteReason + '».')
    lines.push(quantity ? 'Уточните, какую партию можно заказать на этот объём, цену за единицу и итоговую стоимость.' : 'Уточните минимальный объём заказа и цену за ' + unitLabel(offer.unit) + ' для разных объёмов.')
  }
  if (!offer.packQuantity && offer.unit !== 'pack-50g') lines.push('Какие варианты фасовки доступны?')
  if (city && city !== 'Россия') {
    lines.push(supplier.deliveryScope === 'RU'
      ? 'Пункт доставки — ' + city + '. Сколько будут стоить перевозка и разгрузка и когда можно получить товар?'
      : 'Пункт доставки — ' + city + '. Возможна ли доставка туда и каковы её стоимость и срок?')
  } else {
    lines.push(supplier.deliveryScope === 'RU'
      ? 'Сколько занимает отгрузка и как рассчитывается стоимость перевозки по России?'
      : 'Уточните, в какие регионы вы доставляете, сроки отгрузки и тарифы перевозки.')
  }
  if (offer.category === 'bakery-ingredients') lines.push('Какие документы о качестве вы можете предоставить на эту партию?')
  return lines.join('\n\n')
}

const forms = new Intl.PluralRules('ru')
export function candidateCount(count: number) {
  const names: Record<string, string> = { one: 'поставщик', few: 'поставщика', many: 'поставщиков' }
  return count + ' ' + (names[forms.select(count)] ?? 'поставщиков')
}
