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

Открой шестерёнку Roll20. Рядом с цветами полосок найди список **Окраска ХП** и выбери **Полоса 1, 2, 3, 4** или **Выкл.** Это одна настройка на кампанию: окрашиваются все токены на слое объектов с заполненным выбранным баром и положительным максимумом. ГМ-слой и слой карты не окрашиваются. Полоски и цифры скрываются обычными настройками Roll20.

Выбор сохраняется в браузере мастера для этой кампании. Пока у мастера открыт Roll20, оттенок обновляется на загруженных страницах. При выключении исходные цвета восстанавливаются по мере загрузки страниц. Идея: [Aura/Tint HealthColor от DXWarlock](https://app.roll20.net/forum/post/4630083/script-aura-slash-tint-healthcolor/).

Спасибо [TheGiddyLimit](https://github.com/TheGiddyLimit/betterR20) и [DeathStalker471](https://github.com/DeathStalker471/betterR20) за betteR20 и поддержку Jumpgate.
