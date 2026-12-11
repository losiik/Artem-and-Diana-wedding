// Локальные настройки сайта — аналог .env.
//
// Скопируйте этот файл в js/config.js и заполните. js/config.js не попадает
// в git (.gitignore). В Docker файл не нужен: контейнер создаёт его сам
// из .env (RSVP_ENDPOINT, CONTACT_PHONE, CONTACT_TELEGRAM).
//
// rsvpEndpoint — адрес веб-приложения Google Apps Script (docs/google-sheets.md).
//   Без адреса анкета на localhost работает в тестовом режиме (мок),
//   а на настоящем домене показывает гостю ошибку отправки.
// contactPhone, contactTelegram — контакты Дианы на последней полосе.
//   Пусто — на localhost видна заглушка, на домене строка скрыта.
window.WEDDING_CONFIG = {
  rsvpEndpoint: "",
  contactPhone: "", //    например "+7 999 123-45-67"
  contactTelegram: "", // ник, например "diana_ivanova"
};
