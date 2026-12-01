ALTER TABLE suppliers ADD COLUMN profile jsonb
    CHECK (profile IS NULL OR jsonb_typeof(profile) = 'object');

-- Only newly inserted, reserved demo suppliers can receive the sample assortment.
-- Their internal source links stay within the application.
WITH fixtures(n, slug, name, city, depot, dispatch, reviews) AS (VALUES
    (1, 'volna', 'Волна и зерно', 'kazan', 'Склад «Речной ряд», корпус 1', 1,
     '[{"author":"Столовая на холме","rating":5,"text":"Воду привезли до обеденной смены, накладные были готовы."},{"author":"Кухня № 8","rating":5,"text":"Палеты промаркированы по партиям, удобно принимать."},{"author":"Мини-маркет","rating":4,"text":"Согласовали замену фасовки до отгрузки."}]'),
    (2, 'belyi-ambar', 'Белый амбар', 'moscow', 'Терминал «Клевер», склад 2', 2,
     '[{"author":"Кафе во дворе","rating":4,"text":"Весь объём приехал в пределах согласованного окна."},{"author":"Оптовая кухня","rating":3,"text":"При корректировке счёта пришлось напомнить о заказе."},{"author":"Ресторан при гостинице","rating":4,"text":"Менеджер согласовал замену перед отправкой, отгрузили вовремя."}]'),
    (3, 'balt-korzina', 'Балтийская корзина', 'saint-petersburg', 'Парк «Маяк», корпус Б', 1,
     '[{"author":"Кофейня у залива","rating":5,"text":"По звонку прислали документы с номерами партий."},{"author":"Городская кухня","rating":4,"text":"Упаковка целая, водитель предупредил заранее."},{"author":"Буфет на первом","rating":5,"text":"Воду доставили за одно утро."}]'),
    (4, 'list-i-kolos', 'Лист и колос', 'kazan', 'Комплекс «Травник», склад 4', 2,
     '[{"author":"Семейное кафе","rating":4,"text":"Хорошо упакованы мешки, на таре есть вся маркировка."},{"author":"Кулинарная школа","rating":4,"text":"Спецификацию прислали в день запроса."}]'),
    (5, 'mos-lug', 'Луговая кладовая', 'moscow', 'Хаб «Сноп», секция 5', 1,
     '[{"author":"Фермерская лавка","rating":5,"text":"Курьер успел до открытия, сроки годности проверили вместе."},{"author":"Кафетерий","rating":4,"text":"Помогли собрать смешанный заказ на неделю."}]'),
    (6, 'neva-baza', 'Невский припас', 'saint-petersburg', 'Терминал «Гавань», блок 6', 3,
     '[{"author":"Ресторан у канала","rating":3,"text":"Перенос отгрузки согласовали только в день поставки."},{"author":"Закупщик столовой","rating":2,"text":"Часть коробов задержали, вторую машину ждали два дня."},{"author":"Лавка у сквера","rating":3,"text":"Заказ довезли полностью, но дату перенесли на следующий день."}]'),
    (7, 'tri-polia', 'Три поля', 'kazan', 'Площадка «Раздолье», корпус В', 1,
     '[{"author":"Магазин у парка","rating":5,"text":"Подобрали нужные позиции, привезли полную партию."},{"author":"Кухня пансионата","rating":5,"text":"Склад подтвердил окно разгрузки сразу после оплаты."}]'),
    (8, 'mednyi-kovsh', 'Медный ковш', 'moscow', 'Ряд «Кухонный», склад 8', 2,
     '[{"author":"Кейтеринг","rating":4,"text":"Срок выдержали, замену товара предварительно согласовали."},{"author":"Чайная","rating":5,"text":"Счёт и документы совпали с заявкой."}]'),
    (9, 'tihaya-pristan', 'Тихая пристань', 'saint-petersburg', 'Хаб «Фарватер», склад 9', 2,
     '[{"author":"Лавка на углу","rating":3,"text":"Поставка полная, но пришлось уточнять время приезда."},{"author":"Гостевая кухня","rating":4,"text":"Второй заказ пришёл точно в оговорённый день."}]'),
    (10, 'yantarnyi-riad', 'Янтарный ряд', 'kazan', 'Терминал «Янтарь», секция 10', 1,
     '[{"author":"Сеть буфетов","rating":5,"text":"Помогли разделить объём по трём точкам."},{"author":"Кухня отеля","rating":4,"text":"Вопрос с документами решили до разгрузки."}]'),
    (11, 'polnaya-mera', 'Полная мера', 'moscow', 'Складской двор «Мера», корпус А', 2,
     '[{"author":"Бистро","rating":4,"text":"Партия без повреждений, накладную передали с заказом."},{"author":"Продуктовая лавка","rating":4,"text":"За несколько дней подтвердили наличие на следующую неделю."}]'),
    (12, 'severnyi-lot', 'Северный лот', 'saint-petersburg', 'Парк «Полюс», склад 12', 3,
     '[{"author":"Кафе на станции","rating":3,"text":"К нужной смене опоздали, хотя упаковка была целой."},{"author":"Кулинария","rating":4,"text":"Предупредили о недостающем коробе и скорректировали счёт."}]')
), inserted AS (
    INSERT INTO suppliers(id, name, website, contact_email, delivery_scope, source_url, checked_at, profile)
    SELECT 'demo-' || slug, name, '', '', 'RU', '/#supplier/demo-' || slug, TIMESTAMPTZ '2026-12-01 00:00:00+00',
        jsonb_build_object('demo', true, 'warehouseCity', city, 'warehouseAddress', depot,
            'dispatchDays', dispatch, 'reviews', reviews::jsonb)
    FROM fixtures
    ON CONFLICT (id) DO NOTHING
    RETURNING id, source_url, checked_at
), products(group_no, sku, name, search_name, category, unit, base_kopecks, wholesale_from, pack) AS (VALUES
    (0, 'water', 'Вода питьевая негазированная', 'вода питьевая негазированная', 'beverages', 'l', 3400, 60, 1),
    (0, 'cocoa', 'Какао-порошок натуральный', 'какао порошок натуральный', 'bakery-ingredients', 'kg', 105000, 25, 1),
    (1, 'rice', 'Рис длиннозёрный', 'рис длиннозерный', 'groceries', 'kg', 9200, 50, 5),
    (1, 'cream', 'Сливки питьевые 10%', 'сливки питьевые 10', 'dairy', 'l', 14000, 20, 1),
    (2, 'milk', 'Молоко пастеризованное 3,2%', 'молоко пастеризованное 3 2', 'dairy', 'l', 7900, 30, 1),
    (2, 'apples', 'Яблоки сезонные', 'яблоки сезонные', 'produce', 'kg', 10800, 40, 5),
    (3, 'buckwheat', 'Крупа гречневая ядрица', 'крупа гречневая ядрица', 'groceries', 'kg', 7600, 40, 1),
    (3, 'eggs', 'Яйца куриные С1', 'яйца куриные с1', 'eggs', 'pcs', 1050, 300, 10),
    (4, 'oil', 'Масло подсолнечное', 'масло подсолнечное', 'groceries', 'l', 12300, 30, 1),
    (4, 'carrots', 'Морковь столовая', 'морковь столовая', 'produce', 'kg', 4300, 50, 5)
)
INSERT INTO offers(id, supplier_id, name, search_name, category, search_category, unit, source_url,
                  prices, checked_at, price_list_date, pack_quantity, order_note)
SELECT s.id || '-' || p.sku, s.id, p.name, p.search_name, p.category, replace(p.category, '-', ' '), p.unit, s.source_url,
    jsonb_build_array(
        jsonb_build_object('minQuantity', p.pack, 'unitPriceKopecks', p.base_kopecks * (90 + f.n * 2) / 100),
        jsonb_build_object('minQuantity', p.wholesale_from, 'unitPriceKopecks', p.base_kopecks * (84 + f.n * 2) / 100)),
    s.checked_at, DATE '2026-12-01', p.pack, 'Оптовая цена действует при достижении указанного объёма.'
FROM inserted s
JOIN fixtures f ON s.id = 'demo-' || f.slug
JOIN products p ON p.group_no = 0 OR p.group_no IN (1 + f.n % 4, 1 + (f.n + 1) % 4)
ON CONFLICT (id) DO NOTHING;
