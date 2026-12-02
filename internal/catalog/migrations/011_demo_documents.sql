-- Each certificate describes one offer actually in the supplier's assortment.
-- Keep one demo supplier without documents to demonstrate the unpublished state.
WITH selected AS (
    SELECT s.id, o.id AS offer_id, o.name AS product
    FROM suppliers s
    CROSS JOIN LATERAL (
        SELECT id, name FROM offers
        WHERE supplier_id = s.id
        ORDER BY (id = s.id || '-water') DESC, id LIMIT 1
    ) o
    WHERE s.id LIKE 'demo-%' AND s.id <> 'demo-neva-baza'
      AND s.source_url = '/#supplier/' || s.id AND s.profile @> '{"demo":true}'
      AND NOT (s.profile ? 'documents')
)
UPDATE suppliers s
SET profile = jsonb_set(s.profile, '{documents}', jsonb_build_array(
    jsonb_build_object('id', 'quality', 'kind', 'certificate', 'title', 'Сертификат качества',
        'description', 'В образце зафиксирована проверка целостности упаковки и совпадения маркировки с товаром в накладной.',
        'offerId', selected.offer_id, 'product', selected.product),
    jsonb_build_object('id', 'acceptance', 'kind', 'terms', 'title', 'Условия приёмки партии',
        'description', 'При получении закупщик сверяет количество мест и товар по накладной, осматривает упаковку и фиксирует расхождения до подписания документов.')
))
FROM selected WHERE s.id = selected.id;
