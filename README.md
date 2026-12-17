# R20zim

Аддон для Roll20 поверх **betteR20 Сталкера**. Оригинал не заменяет, данные 5etools не включает.

- **Токен из URL** в меню ПКМ по пустому месту карты.
- **Set Image from URL** над «Удалить вариант» в вариативных таблицах.
- JSON-импорт и экспорт записок мастера.
- 🐹 Индикатор загрузки карты или токена.

## Установка

1. Установи [релиз betteR20 Сталкера](https://github.com/DeathStalker471/betterR20/releases/latest) в Tampermonkey. Если он уже установлен, пропусти шаг.
2. [Установи R20zim](https://raw.githubusercontent.com/Ozim92/R20zim/main/R20zim.user.js) и обнови вкладку Roll20.
3. Если стоят старый Roll20 Handout JSON или пробная **полная** сборка R20zim из ZIP, отключи их, чтобы функции не дублировались.

Для изображений нужна прямая HTTPS-ссылка. После смены иконки варианта нажми **Save Changes**. Инструменты доступны мастеру кампании.

Tampermonkey проверяет обновления R20zim по ссылке установки. При выпуске новой версии меняется `@version`; betteR20 обновляется отдельно.

Спасибо [TheGiddyLimit](https://github.com/TheGiddyLimit/betterR20) и [DeathStalker471](https://github.com/DeathStalker471/betterR20) за betteR20 и поддержку Jumpgate.
