import { ShoppingCart, Store } from 'lucide-react'
import { rub, supplierName, unitLabel, type Entry } from './model'
import { Modal } from '../ui/Modal'
import { Contact, deliveryTerms, Sources, terms, total } from './offerDetails'
import { FavoriteButton } from '../favorites/FavoriteButton'
import { favoriteOffer, favoriteSupplier } from '../favorites/favorites'
import { SupplierDocuments } from '../suppliers/SupplierDocuments'
import './dialogs.css'

export function OfferDialog({ entry, onClose, onSave }: { entry: Entry; onClose: () => void; onSave?: () => void }) {
  const { offer } = entry
  return (
    <Modal title={supplierName(entry)} subtitle={offer.name + (entry.supplier?.profile?.demo ? ' · Демо' : '')} onClose={onClose}>
      <div className="om-body om-offer-body">
        <div className="om-price-group">
          <div className="om-quote">
            <span>{offer.quote ? 'Стоимость ' + offer.quote.quantity + ' ' + unitLabel(offer.quote.unit) : 'Стоимость партии'}</span>
            <strong>{total(offer)}</strong>
            <p>{offer.quote ? rub(offer.quote.unitPriceKopecks) + ' за ' + unitLabel(offer.unit) + ' · без доставки' : offer.quoteReason}</p>
          </div>
          <div className="favorite-actions">
            {onSave && <button type="button" className="details-button save-offer-button" onClick={onSave}><ShoppingCart size={16} aria-hidden />Добавить в закупку</button>}
            <FavoriteButton item={favoriteOffer(entry)} compact />
          </div>
        </div>
        <section className="om-section"><h3>Поставщик</h3>
          <div className="favorite-actions"><a className="details-button om-profile-button" href={'#supplier/' + encodeURIComponent(offer.supplierId)} onClick={onClose}>
            <Store size={17} aria-hidden />Профиль и ассортимент
          </a>{entry.supplier && <FavoriteButton item={favoriteSupplier(entry.supplier)} compact />}</div>
          <Contact entry={entry} />
        </section>
        <section className="om-section">
          <h3>Условия предложения</h3>
          <dl className="om-dl">{[...deliveryTerms, ...terms].map(term => (
            <div key={term.label}><dt>{term.label}</dt><dd>{term.value(entry)}</dd></div>
          ))}</dl>
        </section>
        <section className="om-section"><h3>Документы и сертификаты</h3>
          <SupplierDocuments supplier={entry.supplier} offerId={offer.id} />
        </section>
        <section className="om-section"><h3>Источники</h3><Sources entry={entry} /></section>
      </div>
    </Modal>
  )
}
