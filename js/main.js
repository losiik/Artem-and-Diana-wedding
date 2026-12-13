(() => {
  "use strict";

  document.documentElement.classList.remove("no-js");

  // =======================================================================
  // НАСТРОЙКИ
  // =======================================================================
  // Локальные настройки (аналог .env) приходят из js/config.js — его нет
  // в git, образец лежит в js/config.example.js.
  const LOCAL_CONFIG = window.WEDDING_CONFIG || {};

  // Мок анкеты разрешён только при локальной разработке. На настоящем
  // домене без адреса ответ потерялся бы молча, поэтому там будет ошибка.
  const IS_LOCAL = ["localhost", "127.0.0.1", "[::1]", ""].includes(location.hostname);

  const CONFIG = {
    // Адрес веб-приложения Google Apps Script, которое пишет ответы
    // в Google Таблицу: https://script.google.com/macros/s/…/exec
    // Задаётся в js/config.js. Как получить — docs/google-sheets.md.
    // Если адреса нет, на localhost работает мок: ответ никуда не уходит,
    // только пишется в консоль и в localStorage этого браузера.
    rsvpEndpoint: LOCAL_CONFIG.rsvpEndpoint || "",
    rsvpTimeoutMs: 20000,

    venueAddress: "Московская область, городской округ Щёлково, деревня Гребнево, 1",

    // Событие для кнопок «Добавить в календарь» Google и Яндекс.
    // Для Apple то же самое лежит в artem-i-diana.ics — менять вместе.
    event: {
      title: "Свадьба Артёма и Дианы",
      start: "20270208T110000Z", // 14:00 по Москве
      end: "20270208T190000Z", //   22:00 по Москве
      location: "Усадьба Гребнево, Московская область, городской округ Щёлково, деревня Гребнево, 1",
      details: [
        "Сбор гостей — 14:00",
        "Церемония — 15:00",
        "Банкет — 15:30",
        "Завершение вечера — 22:00",
        "",
        "Дресс-код: шалфейный зелёный, ледяной голубой, тёмно-синий, серебристый.",
      ].join("\n"),
    },

    storageKey: "wedding-rsvp:answer",
    mockLogKey: "wedding-rsvp:mock-log",
  };

  const NOT_ATTENDING = "Не смогу";

  // =======================================================================
  // Утилиты
  // =======================================================================
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const storage = {
    get(key) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* приватный режим и т.п. — не критично */
      }
    },
  };

  let toastTimer = null;
  function showToast(message) {
    const box = $("#toast");
    if (!box) return;
    box.textContent = message;
    box.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove("is-visible"), 2200);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const temp = document.createElement("textarea");
    temp.value = text;
    temp.setAttribute("readonly", "");
    temp.style.position = "fixed";
    temp.style.opacity = "0";
    document.body.appendChild(temp);
    temp.select();
    const ok = document.execCommand("copy");
    temp.remove();
    if (!ok) throw new Error("copy failed");
  }

  // =======================================================================
  // Персональное обращение: ?to=Дорогая%20Маша
  // =======================================================================
  function readInvitee() {
    const raw = new URLSearchParams(window.location.search).get("to") || "";
    return raw.replace(/\s+/g, " ").trim().slice(0, 80);
  }

  function applyGreeting(invitee) {
    if (!invitee) return;
    const el = $("#greeting");
    if (!el) return;
    el.textContent = /[!?.…]$/.test(invitee) ? invitee : `${invitee}!`;
  }

  // =======================================================================
  // Фотографии: плавное проявление после загрузки
  // =======================================================================
  function initPhotos() {
    $$(".photo img").forEach((img) => {
      const frame = img.closest(".photo");
      const onLoad = () => frame.classList.add("is-loaded");
      const onError = () => frame.classList.add("is-error");

      if (img.complete) {
        if (img.naturalWidth > 0) onLoad();
        else if (img.getAttribute("src")) onError();
      }
      img.addEventListener("load", onLoad);
      img.addEventListener("error", onError);
    });
  }

  // =======================================================================
  // Адрес площадки
  // =======================================================================
  function initVenue() {
    $$("[data-copy-address]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await copyText(CONFIG.venueAddress);
          showToast("адрес скопирован");
        } catch {
          showToast(CONFIG.venueAddress);
        }
      });
    });
  }

  // =======================================================================
  // Добавить в календарь
  // =======================================================================
  function eventDetails(ev) {
    // Ссылка на приглашение без личного ?to=, чтобы её можно было открыть из события
    const pageUrl = /^https?:$/.test(window.location.protocol)
      ? window.location.origin + window.location.pathname
      : "";
    return pageUrl ? `${ev.details}\n\nПриглашение: ${pageUrl}` : ev.details;
  }

  function googleCalendarUrl(ev) {
    const params = new URLSearchParams({
      action: "TEMPLATE",
      text: ev.title,
      dates: `${ev.start}/${ev.end}`,
      ctz: "Europe/Moscow",
      location: ev.location,
      details: eventDetails(ev),
    });
    return `https://calendar.google.com/calendar/render?${params}`;
  }

  // У Яндекс Календаря нет официальной ссылки «добавить событие».
  // Форма calendar.yandex.ru/event принимает name, description, location,
  // startTs, endTs (проверено вручную, декабрь 2026), но без входа в аккаунт
  // параметры теряются. Поэтому ведём через паспорт: после входа (или выбора
  // аккаунта) Яндекс возвращает гостя на уже заполненную форму.
  function yandexCalendarUrl(ev) {
    const iso = (ts) => ts.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z");
    const params = new URLSearchParams({
      name: ev.title,
      description: eventDetails(ev),
      location: ev.location,
      startTs: iso(ev.start),
      endTs: iso(ev.end),
    });
    const eventUrl = `https://calendar.yandex.ru/event?${params}`;
    return `https://passport.yandex.ru/auth?retpath=${encodeURIComponent(eventUrl)}`;
  }

  function initCalendar() {
    const links = {
      google: googleCalendarUrl(CONFIG.event),
      yandex: yandexCalendarUrl(CONFIG.event),
    };
    $$("[data-cal]").forEach((a) => {
      const url = links[a.dataset.cal];
      if (url) a.href = url;
    });
  }

  // =======================================================================
  // Отправка анкеты
  // =======================================================================
  async function sendRsvp(payload) {
    if (!CONFIG.rsvpEndpoint) {
      if (!IS_LOCAL) {
        throw new Error("адрес анкеты не задан: на хостинге нет js/config.js или в нём пустой rsvpEndpoint");
      }
      // ---- МОК -----------------------------------------------------------
      console.info("[RSVP mock] эндпоинт не настроен, ответ никуда не отправлен:", payload);
      const log = storage.get(CONFIG.mockLogKey) || [];
      log.push(payload);
      storage.set(CONFIG.mockLogKey, log);
      await new Promise((resolve) => setTimeout(resolve, 700));
      return;
    }

    // Google Apps Script. Тело уходит как text/plain — это «простой» запрос
    // без CORS-preflight. Google отвечает редиректом на googleusercontent.com,
    // fetch проходит его сам; в ответе JSON {ok: true} от google-apps-script/Code.gs.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONFIG.rsvpTimeoutMs);
    try {
      const res = await fetch(CONFIG.rsvpEndpoint, {
        method: "POST",
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const result = await res.json().catch(() => null);
      if (!result || result.ok !== true) {
        throw new Error(`Apps Script: ${(result && result.error) || "неожиданный ответ"}`);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  // =======================================================================
  // Анкета
  // =======================================================================
  function initRsvp(invitee) {
    const form = $("#rsvp-form");
    if (!form) return;

    const details = $("#rsvp-details");
    const errorBox = $("#rsvp-error");
    const submitBtn = $("#rsvp-submit");
    const done = $("#rsvp-success");
    const doneLabel = $("#rsvp-success-label");
    const doneTitle = $("#rsvp-success-title");
    const doneText = $("#rsvp-success-text");
    const editBtn = $("#rsvp-edit");
    const doneCalendar = $("#rsvp-addcal");

    const nameInput = form.elements.fullName;
    const allergiesInput = form.elements.allergies;
    const drinkInputs = $$('input[name="drinks"]', form);
    const radios = (name) => $$(`input[name="${name}"]`, form);
    const checkedValue = (name) => radios(name).find((r) => r.checked)?.value || "";

    const isAttending = () => checkedValue("attendance") !== NOT_ATTENDING;

    function syncDetails() {
      details.hidden = checkedValue("attendance") === NOT_ATTENDING;
    }

    function clearError() {
      errorBox.hidden = true;
      errorBox.textContent = "";
      $$("[aria-invalid]", form).forEach((el) => el.removeAttribute("aria-invalid"));
    }

    function showError(message, target) {
      errorBox.textContent = message;
      errorBox.hidden = false;
      if (target) {
        const holder = target.closest("fieldset") || target;
        holder.setAttribute("aria-invalid", "true");
        target.focus({ preventScroll: true });
        holder.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }

    function collect() {
      const attendance = checkedValue("attendance");
      const attending = attendance && attendance !== NOT_ATTENDING;
      return {
        submittedAt: new Date().toISOString(),
        invitedAs: invitee,
        fullName: nameInput.value.replace(/\s+/g, " ").trim(),
        attendance,
        drinks: attending ? drinkInputs.filter((i) => i.checked).map((i) => i.value).join(", ") : "",
        transfer: attending ? checkedValue("transfer") : "",
        allergies: attending ? allergiesInput.value.trim() : "",
      };
    }

    function validate(data) {
      if (!data.fullName) return ["Пожалуйста, укажите ФИО.", nameInput];
      if (!data.attendance) return ["Отметьте, сможете ли вы прийти.", radios("attendance")[0]];
      if (data.attendance !== NOT_ATTENDING) {
        if (!data.drinks) return ["Отметьте, что будете пить, или «Не пью алкоголь».", drinkInputs[0]];
        if (!data.transfer) return ["Отметьте, нужен ли трансфер.", radios("transfer")[0]];
      }
      return null;
    }

    function fill(data) {
      nameInput.value = data.fullName || "";
      radios("attendance").forEach((r) => (r.checked = r.value === data.attendance));
      const drinks = (data.drinks || "").split(", ");
      drinkInputs.forEach((i) => (i.checked = drinks.includes(i.value)));
      radios("transfer").forEach((r) => (r.checked = r.value === data.transfer));
      allergiesInput.value = data.allergies || "";
      syncDetails();
    }

    function showDone(data, { returning = false } = {}) {
      doneLabel.textContent = returning ? "Вы уже ответили" : "Ответ принят";
      if (doneCalendar) doneCalendar.hidden = data.attendance === NOT_ATTENDING;
      if (data.attendance === NOT_ATTENDING) {
        doneTitle.textContent = "Спасибо, что сообщили";
        doneText.textContent = "Жаль, что вы не сможете прийти. Будем рады встретиться в другой раз.";
      } else {
        doneTitle.textContent = "Спасибо!";
        doneText.textContent = "Ответ записан. Ждём вас 8 февраля в усадьбе Гребнево.";
      }
      form.hidden = true;
      done.hidden = false;
    }

    // «Не пью алкоголь» снимает остальные напитки, и наоборот
    form.addEventListener("change", (e) => {
      const t = e.target;
      if (t.name === "attendance") syncDetails();
      if (t.name === "drinks" && t.checked) {
        const exclusive = t.hasAttribute("data-exclusive");
        drinkInputs.forEach((i) => {
          if (i !== t && i.hasAttribute("data-exclusive") !== exclusive) i.checked = false;
        });
      }
      if (!errorBox.hidden) clearError();
    });

    nameInput.addEventListener("input", () => {
      if (!errorBox.hidden) clearError();
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearError();

      const data = collect();
      const problem = validate(data);
      if (problem) {
        showError(...problem);
        return;
      }

      submitBtn.disabled = true;
      const label = submitBtn.textContent;
      submitBtn.textContent = "Отправляем…";

      try {
        await sendRsvp(data);
        storage.set(CONFIG.storageKey, data);
        showDone(data);
        done.scrollIntoView({ behavior: "smooth", block: "center" });
      } catch (err) {
        console.error("[RSVP] не удалось отправить:", err);
        showError("Не получилось отправить ответ. Попробуйте ещё раз чуть позже или напишите Диане.");
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = label;
      }
    });

    editBtn.addEventListener("click", () => {
      done.hidden = true;
      form.hidden = false;
      nameInput.focus({ preventScroll: true });
      form.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    // Гость уже отвечал с этого устройства — покажем его ответ
    const saved = storage.get(CONFIG.storageKey);
    if (saved && saved.fullName) {
      fill(saved);
      showDone(saved, { returning: true });
    } else {
      syncDetails();
    }
  }

  // =======================================================================
  // Контакты Дианы — из js/config.js (в Docker — из CONTACT_PHONE и
  // CONTACT_TELEGRAM в .env). Незаполненный контакт на localhost остаётся
  // заглушкой, а на настоящем домене строка скрывается.
  // =======================================================================
  function initContacts() {
    const phone = String(LOCAL_CONFIG.contactPhone || "").trim();
    const telegram = String(LOCAL_CONFIG.contactTelegram || "")
      .trim()
      .replace(/^https:\/\/t\.me\//, "")
      .replace(/^@/, "");

    const contacts = {
      phone: /^\+?[\d\s()-]{6,20}$/.test(phone)
        ? { href: "tel:" + phone.replace(/[^\d+]/g, ""), text: phone }
        : null,
      telegram: /^[A-Za-z0-9_]{4,32}$/.test(telegram)
        ? { href: "https://t.me/" + telegram, text: "@" + telegram }
        : null,
    };

    let shown = 0;
    Object.entries(contacts).forEach(([kind, value]) => {
      const link = $(`[data-contact="${kind}"]`);
      if (!link) return;
      if (value) {
        link.href = value.href;
        link.textContent = value.text;
        link.removeAttribute("data-tbd");
        shown++;
      } else if (!IS_LOCAL) {
        link.closest("dl > div").hidden = true;
      }
    });

    // На домене без единого контакта прячем и фразу «пишите или звоните Диане»
    if (!shown && !IS_LOCAL) {
      $$(".contacts__text, .contacts__list").forEach((el) => (el.hidden = true));
    }
  }

  // =======================================================================
  // Печать с обратной стороны листа: плитка размножается на всю высоту
  // страницы (высота меняется, например, когда раскрывается анкета)
  // =======================================================================
  function initBleedThrough() {
    const stack = $("#bleed-stack");
    const tile = stack && stack.firstElementChild;
    if (!tile) return;

    const sync = () => {
      const needed = Math.ceil(document.documentElement.scrollHeight / (tile.offsetHeight || 1600));
      while (stack.children.length < Math.min(needed, 40)) {
        stack.append(tile.cloneNode(true));
      }
    };

    sync();
    window.addEventListener("load", sync);
    if ("ResizeObserver" in window) {
      new ResizeObserver(sync).observe($(".broadsheet") || document.body);
    } else {
      window.addEventListener("resize", sync);
    }
  }

  // =======================================================================
  // Напоминание для разработки: какие данные ещё не заполнены
  // =======================================================================
  function reportPlaceholders() {
    const items = $$("[data-tbd]").map((el) => el.getAttribute("data-tbd"));
    if (items.length) {
      console.info(`[TODO] заглушки на странице (${items.length}):\n- ` + [...new Set(items)].join("\n- "));
    }
  }

  // =======================================================================
  const invitee = readInvitee();
  applyGreeting(invitee);
  initPhotos();
  initVenue();
  initCalendar();
  initRsvp(invitee);
  initContacts();
  initBleedThrough();
  reportPlaceholders();
})();
