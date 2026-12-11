/**
 * Анкета свадебного сайта Артема и Дианы → Google Таблица.
 *
 * Как настроить — docs/google-sheets.md в репозитории сайта.
 *
 *  setup()  — запустить один раз из редактора: создаёт листы «Ответы»
 *             и «Итоги» с заголовками и формулами.
 *  doPost() — принимает ответ гостя с сайта. Если гость с таким же ФИО
 *             уже отвечал, его строка обновляется, а не дублируется.
 *  doGet()  — проверка: открыть адрес веб-приложения в браузере и увидеть
 *             {"ok":true,"message":"Анкета работает"}.
 *
 * @OnlyCurrentDoc  — скрипт работает только с этой таблицей.
 */

const ANSWERS_SHEET = 'Ответы';
const SUMMARY_SHEET = 'Итоги';

// Колонки листа «Ответы», слева направо
const COLUMNS = [
  { key: 'updatedAt', title: 'Время ответа', width: 140 },
  { key: 'fullName', title: 'ФИО', width: 240 },
  { key: 'attendance', title: 'Придёт?', width: 100 },
  { key: 'drinks', title: 'Напитки', width: 260 },
  { key: 'transfer', title: 'Трансфер', width: 100 },
  { key: 'allergies', title: 'Аллергии и ограничения', width: 240 },
  { key: 'invitedAs', title: 'Обращение из ссылки', width: 200 },
  { key: 'answers', title: 'Сколько раз отвечал', width: 90 },
];

// Варианты из анкеты на сайте — для листа «Итоги»
const DRINKS = [
  'Шампанское',
  'Вино красное',
  'Вино белое',
  'Виски',
  'Джин',
  'Водка',
  'Ром',
  'Не пью алкоголь',
];

const MAX_LENGTH = 300;

// ===========================================================================
// Веб-приложение
// ===========================================================================

function doGet() {
  return json_({ ok: true, message: 'Анкета работает' });
}

function doPost(e) {
  let data;
  try {
    data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'bad_json' });
  }

  const answer = {
    fullName: clean_(data.fullName),
    attendance: clean_(data.attendance),
    drinks: clean_(data.drinks),
    transfer: clean_(data.transfer),
    allergies: clean_(data.allergies),
    invitedAs: clean_(data.invitedAs),
  };

  if (!answer.fullName || !answer.attendance) {
    return json_({ ok: false, error: 'missing_fields' });
  }

  // Два гостя могут ответить одновременно — пишем по очереди
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return json_({ ok: false, error: 'busy' });
  }

  try {
    const sheet = getAnswersSheet_();
    const rowIndex = findGuestRow_(sheet, answer.fullName);
    const answersCol = col_('answers');
    const previousCount = rowIndex
      ? Number(sheet.getRange(rowIndex, answersCol).getValue()) || 1
      : 0;

    const row = COLUMNS.map(function (c) {
      if (c.key === 'updatedAt') return new Date();
      if (c.key === 'answers') return previousCount + 1;
      return answer[c.key];
    });

    if (rowIndex) {
      sheet.getRange(rowIndex, 1, 1, row.length).setValues([row]);
    } else {
      sheet.appendRow(row);
    }

    return json_({ ok: true, updated: Boolean(rowIndex) });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'write_failed' });
  } finally {
    lock.releaseLock();
  }
}

// ===========================================================================
// Первичная настройка таблицы
// ===========================================================================

function setup() {
  const ss = SpreadsheetApp.getActive();

  // --- Ответы ---
  const answers = getAnswersSheet_();
  answers.setFrozenRows(1);
  answers
    .getRange(1, 1, 1, COLUMNS.length)
    .setValues([COLUMNS.map(function (c) { return c.title; })])
    .setFontWeight('bold')
    .setBackground('#E5E2DA')
    .setWrap(true)
    .setVerticalAlignment('middle');
  COLUMNS.forEach(function (c, i) {
    answers.setColumnWidth(i + 1, c.width);
  });
  answers.getRange(2, col_('updatedAt'), answers.getMaxRows() - 1, 1).setNumberFormat('dd.MM.yyyy HH:mm');
  answers.getRange(2, 1, answers.getMaxRows() - 1, COLUMNS.length).setWrap(true).setVerticalAlignment('top');

  // --- Итоги ---
  const summary = ss.getSheetByName(SUMMARY_SHEET) || ss.insertSheet(SUMMARY_SHEET);
  summary.clear();

  const range = function (key) {
    const letter = String.fromCharCode(64 + col_(key));
    return "'" + ANSWERS_SHEET + "'!" + letter + '2:' + letter;
  };

  const rows = [
    ['Гости', ''],
    ['Ответили', '=COUNTA(' + range('fullName') + ')'],
    ['Придут', '=COUNTIF(' + range('attendance') + ',"Буду")'],
    ['Не смогут', '=COUNTIF(' + range('attendance') + ',"Не смогу")'],
    ['Нужен трансфер', '=COUNTIF(' + range('transfer') + ',"Нужен")'],
    ['Есть аллергии или ограничения', '=COUNTIF(' + range('allergies') + ',"?*")'],
    ['', ''],
    ['Напитки (сколько гостей отметили)', ''],
  ].concat(
    DRINKS.map(function (drink) {
      return [drink, '=COUNTIF(' + range('drinks') + ',"*' + drink + '*")'];
    })
  );

  summary.getRange(1, 1, rows.length, 2).setValues(rows);
  summary.setColumnWidth(1, 280);
  summary.setColumnWidth(2, 90);
  [1, 8].forEach(function (r) {
    summary.getRange(r, 1, 1, 2).setFontWeight('bold').setBackground('#E5E2DA');
  });

  // Пустой лист по умолчанию больше не нужен
  ['Лист1', 'Sheet1'].forEach(function (name) {
    const sheet = ss.getSheetByName(name);
    if (sheet && sheet.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sheet);
    }
  });

  ss.setActiveSheet(answers);
}

// ===========================================================================
// Вспомогательное
// ===========================================================================

function getAnswersSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName(ANSWERS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(ANSWERS_SHEET, 0);
    sheet.appendRow(COLUMNS.map(function (c) { return c.title; }));
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** Номер строки гостя с таким же ФИО (без учёта регистра, ё/е и пробелов) или 0. */
function findGuestRow_(sheet, fullName) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;

  const target = normalizeName_(fullName);
  const names = sheet.getRange(2, col_('fullName'), lastRow - 1, 1).getValues();
  for (let i = names.length - 1; i >= 0; i--) {
    if (normalizeName_(names[i][0]) === target) return i + 2;
  }
  return 0;
}

function normalizeName_(value) {
  return String(value)
    .replace(/^'/, '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Номер колонки по ключу (с 1). */
function col_(key) {
  for (let i = 0; i < COLUMNS.length; i++) {
    if (COLUMNS[i].key === key) return i + 1;
  }
  throw new Error('Нет колонки ' + key);
}

/**
 * Приводит значение к короткой строке. Текст, который начинается с = + - @,
 * экранируется апострофом, чтобы таблица не приняла его за формулу.
 */
function clean_(value) {
  let s = String(value == null ? '' : value)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LENGTH);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
