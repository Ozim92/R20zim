# R20zim

<img src="./hamster.gif" width="240" alt="Хомяк R20zim">

Аддон для Roll20 поверх **betteR20 Сталкера**. Оригинал не заменяет, данные 5etools не включает.

- **Токен из URL** в меню ПКМ по пустому месту карты.
- **Set Image from URL** в вариативных таблицах.
- JSON-импорт и экспорт записок мастера.
- 🐹 Индикатор загрузки карты или токена.

## Установка

1. **Только Firefox.** [Tampermonkey](https://addons.mozilla.org/firefox/addon/tampermonkey/).
2. Установи [релиз betteR20 Сталкера](https://github.com/DeathStalker471/betterR20/releases/download/v1.36.1.13/betteR20-charactermancer.user.js) в Tampermonkey.
3. [Установи R20zim](https://raw.githubusercontent.com/Ozim92/R20zim/main/R20zim.user.js) и
4. В идеале вычистить куки для roll20~
5. Обнови вкладку Roll20.

## Окраска по ХП

Мастер выделяет токены на слое объектов, нажимает ПКМ → **ХП: включить окраску** и выбирает бар с ХП (1–3). Заполни текущее и максимальное ХП. Полоски и цифры скрываются обычными настройками Roll20, аддон их не меняет. Игрокам передаётся только оттенок: жёлтый ниже 75%, оранжевый от половины, красный от четверти, серый на нуле. При отключении возвращается исходный цвет.

Обновление оттенка работает, пока у мастера открыта нужная страница. Выбор токенов хранится в его браузере. Идея: [Aura/Tint HealthColor от DXWarlock](https://app.roll20.net/forum/post/4630083/script-aura-slash-tint-healthcolor/).

Спасибо [TheGiddyLimit](https://github.com/TheGiddyLimit/betterR20) и [DeathStalker471](https://github.com/DeathStalker471/betterR20) за betteR20 и поддержку Jumpgate.
