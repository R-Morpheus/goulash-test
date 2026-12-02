import { ExternalLink, FileCheck2, FileText } from 'lucide-react';
import type { Entry, Supplier } from '../offers/model';
import './supplier-documents.css';

function published(supplier: Supplier | null, offerId?: string) {
  return (supplier?.profile?.documents ?? []).filter(doc => !offerId || !doc.offerId || doc.offerId === offerId);
}

const unpublished = 'В каталоге пока нет документов и сертификатов этого поставщика.';
const noCertificates = 'Сертификаты на этот товар пока не опубликованы.';

export function documentSummary({ supplier, offer }: Entry) {
  const documents = published(supplier, offer.id);
  if (!documents.length) return 'Документы и сертификаты на этот товар пока не опубликованы.';
  const titles = documents.map(doc => doc.title + (supplier?.profile?.demo ? ' · образец' : ''));
  if (!documents.some(doc => doc.kind === 'certificate')) titles.push(noCertificates);
  return titles.join('\n');
}

export function SupplierDocuments({ supplier, offerId }: { supplier: Supplier | null; offerId?: string }) {
  const documents = published(supplier, offerId);
  if (!supplier || !documents.length) return <p className="document-status">{offerId
    ? 'Документы и сертификаты на этот товар пока не опубликованы.' : unpublished}</p>;
  return <div className="supplier-documents">
    <ul>{documents.map(doc => {
      const Icon = doc.kind === 'certificate' ? FileCheck2 : FileText;
      return <li key={doc.id}>
        <a href={'/api/v1/suppliers/' + encodeURIComponent(supplier.id) + '/documents/' + encodeURIComponent(doc.id)}
          target="_blank" rel="noopener noreferrer">
          <Icon size={20} aria-hidden />
          <span><strong>{doc.title}</strong><small>{doc.product || 'Весь ассортимент'}{supplier?.profile?.demo && ' · Демообразец'}</small></span>
          <ExternalLink size={15} aria-hidden />
        </a>
      </li>;
    })}</ul>
    {!documents.some(doc => doc.kind === 'certificate') && <p className="document-status">{offerId
      ? noCertificates : 'Сертификаты поставщика пока не опубликованы.'}</p>}
  </div>;
}
