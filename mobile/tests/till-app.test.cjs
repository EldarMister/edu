// «Приложения → Касса для Windows»: the card, and the page with the comparison and the address for the till's computer.
const assert = require('node:assert/strict');
const test = require('node:test');
const { createScreen, load } = require('./helpers/screen.cjs');
const { appModules } = require('./helpers/opaque.cjs');

const DIR = 'src/screens/admin/apps/';
const touchables = (screen) => screen.all().filter((node) => node.type === 'FastPressable');

test('the card of the till stands after the online menu and leads to its page', () => {
  for (const width of [390, 1440]) {
    const screen = createScreen(), opened = [];
    const { AppsScreen } = load(DIR + 'AppsScreen.tsx', appModules(screen.hooks, {}, {}, width));
    screen.show(AppsScreen, { onInfo: (app) => opened.push(app) });
    const text = screen.content();
    const order = ['Онлайн-меню для соцсетей', 'Касса для Windows', 'Табло заказов для зала'].map((title) => text.indexOf(title));
    assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], `${width}: ${order}`);
    assert.ok(text.includes('Продаёт, даже когда нет интернета'));
    // A phone cannot install the program: no download button, as in the PWA off Windows.
    assert.equal(text.includes('Скачать'), false);
    screen.act(touchables(screen).find((node) => node.props.accessibilityLabel?.startsWith('Чем она лучше браузера')));
    assert.deepEqual(opened, ['till']);
  }
});

function tillPage({ width = 390, version = '1.1.0' } = {}) {
  const screen = createScreen(), copied = [], notes = [], back = [];
  const known = { '@/config/env': { WEB_URL: 'https://edu-pos.com' },
    '@tanstack/react-query': { useQuery: ({ queryKey }) => (assert.deepEqual(queryKey, ['windows-till-version']), { data: version }) },
    '../qr/useQrSettingsDraft': { useQrNotify: () => ({ success: (text) => notes.push(text), error: (error) => notes.push(error.message) }) },
    '@/features/settings/PrintProgramPage': { TILL_PROGRAM_PATH: '/windows-till', TillProgramPage: 'TillProgramPage' } };
  const modules = appModules(screen.hooks, known, { './AppInfoPage': DIR + 'AppInfoPage.tsx' }, width);
  known['react-native'] = { ...modules['react-native'], Clipboard: { setString: (text) => copied.push(text) } };
  screen.show(load(DIR + 'TillAppPage.tsx', modules).TillAppPage, { onBack: () => back.push(true) });
  return { ...screen, copied, notes, back };
}

test('the page compares the till with the browser and gives the address for the computer', () => {
  for (const width of [390, 1440]) {
    const screen = tillPage({ width });
    const text = screen.content();
    for (const part of ['Чем она лучше кассы в браузере', 'Не видит принтеры', 'edu-pos.com/windows-till', 'Windows 10 и 11', '1.1.0', 'Бесплатно']) assert.ok(text.includes(part), part);
    // The names of the columns stand once above the table, on a phone in every one of the eight rows.
    assert.equal(text.split('Касса в браузере').length - 1, width < 720 ? 8 : 1);
    screen.act(screen.all().find((node) => node.type === 'Button' && node.props.title === 'Скопировать ссылку'));
    assert.deepEqual([screen.copied, screen.notes], [['https://edu-pos.com/windows-till'], ['Ссылка скопирована']]);
  }
  assert.equal(tillPage({ version: null }).content().includes('Версия'), false);
});

test('the guide and the instructions open from the page and lead back to it', () => {
  const screen = tillPage();
  screen.act(touchables(screen).find((node) => screen.text(node) === 'Инструкция'));
  assert.ok(screen.content().includes('Чтобы касса работала без интернета:'));
  screen.act(screen.all().find((node) => node.props.accessibilityRole === 'link'));
  const program = screen.all().find((node) => node.type === 'TillProgramPage');
  assert.equal(program.props.backHint, 'Касса для Windows');
  program.props.onBack();
  screen.draw();
  assert.ok(screen.content().includes('edu-pos.com/windows-till'));
  assert.deepEqual(screen.back, []);
});
