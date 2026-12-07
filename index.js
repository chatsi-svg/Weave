import { catalogPath, lorebookPath, presetPath, readCatalog, readPreset, responseJson } from './docs/protocol.js';
import { saveLorebook } from './lorebooks.js';
import { canRestartWeaveKit, updateWeaveKit } from './weave-kit-update.js';

const context = SillyTavern.getContext();
const settings = context.extensionSettings.weave ??= {};
const fold = name => name.normalize('NFKC').toLocaleLowerCase();

function availableName(title, names, fallback) {
    const cleaned = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 90).replace(/[. ]+$/, '');
    const base = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned) ? `위브 ${cleaned}` : cleaned || fallback;
    const used = new Set(names.map(fold));
    let name = base;
    for (let number = 2; used.has(fold(name)); number++) name = `${base} (${number})`;
    return name;
}

function start() {
    const panel = document.createElement('div');
    panel.className = 'weave-panel inline-drawer';
    panel.innerHTML = `
        <div class="inline-drawer-toggle inline-drawer-header" role="button" tabindex="0" aria-expanded="false" aria-controls="weave-settings-content">
            <b><span aria-hidden="true">🧶</span> 위브</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down" aria-hidden="true"></div>
        </div>
        <div class="inline-drawer-content" id="weave-settings-content">
            <div class="weave-row">
                <button type="button" class="menu_button" data-load>설치된 목록 다시 읽기</button>
                <button type="button" class="menu_button" data-kit>위브키트 업데이트</button>
                <button type="button" class="menu_button" data-kit-restart hidden>위브키트 업데이트 + 실리 재시작</button>
            </div>
            <section class="weave-distribution" aria-label="공개 배포">
                <b>공개 배포</b>
                <div class="weave-row">
                    <label>프리셋 <select data-preset></select></label>
                    <button type="button" class="menu_button" data-new>새 프리셋으로 받기</button>
                </div>
                <div class="weave-row">
                    <label>로어북 <select data-lorebook></select></label>
                    <button type="button" class="menu_button" data-lorebook-save>로어북 받기</button>
                </div>
            </section>
            <section class="weave-distribution" aria-label="비밀번호 배포">
                <b><span aria-hidden="true">🔒</span> 비밀번호 배포</b>
                <p>배포 서버 연결 후 비밀번호로 받을 수 있어요.</p>
            </section>
            <details>
                <summary>위브키트 서버 플러그인 첫 설정 · 서버 재시작</summary>
                <p>구형 플러그인을 쓰는 서버는 관리자가 실리태번 설치 폴더에서 아래 명령을 한 번 실행해 주세요.</p>
                <label>Windows PowerShell
                    <textarea class="text_pole" rows="2" readonly>npx.cmd -y https://github.com/chatsi-svg/-weave-kit/archive/cfdcbc3ceeadff449b01ae4b750429c6e9ce3ab5.tar.gz</textarea>
                </label>
                <label>Linux · macOS · Termux
                    <textarea class="text_pole" rows="2" readonly>npx -y https://github.com/chatsi-svg/-weave-kit/archive/cfdcbc3ceeadff449b01ae4b750429c6e9ce3ab5.tar.gz</textarea>
                </label>
                <p>설치 후 실리 서버를 재시작하세요. 이후에는 관리자가 위의 업데이트 버튼을 누르면 자동으로 내려받아요. 서버 플러그인의 새 버전을 받은 경우에만 서버를 재시작하면 돼요.</p>
                <p><a href="https://github.com/chatsi-svg/Weave#실리태번-서버-재시작" target="_blank" rel="noopener noreferrer">환경별 실리 서버 재시작 방법</a></p>
            </details>
            <p role="status"></p>
        </div>`;
    const header = panel.querySelector('.inline-drawer-header');
    header.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        header.click();
    });
    const presets = panel.querySelector('[data-preset]');
    const lorebooks = panel.querySelector('[data-lorebook]');
    const status = panel.querySelector('[role=status]');
    const loadButton = panel.querySelector('[data-load]');
    const newButton = panel.querySelector('[data-new]');
    const lorebookButton = panel.querySelector('[data-lorebook-save]');
    const kitButton = panel.querySelector('[data-kit]');
    const kitRestartButton = panel.querySelector('[data-kit-restart]');
    const buttons = [loadButton, newButton, lorebookButton, kitButton, kitRestartButton];
    let catalog;
    let busy = false;

    const manager = () => {
        const result = context.getPresetManager('openai');
        if (!result) throw Error('실리태번의 Chat Completion 프리셋 관리자를 열 수 없어요.');
        return result;
    };
    const populate = (select, label, entries) => select.replaceChildren(new Option(label, ''), ...entries
        .filter(entry => !entry.deleted)
        .map(entry => new Option(`${entry.title} · 버전 ${entry.version} · ${entry.id.slice(0, 8)}`, entry.id)));
    populate(presets, '프리셋 선택', []);
    populate(lorebooks, '로어북 선택', []);
    async function run(action) {
        if (busy) return;
        busy = true;
        buttons.forEach(button => { button.disabled = true; });
        status.textContent = '처리 중…';
        try { status.textContent = await action(); }
        catch (error) { status.textContent = error.message; }
        finally {
            busy = false;
            buttons.forEach(button => { button.disabled = false; });
        }
    }
    async function read(path) {
        return responseJson(await fetch(new URL(path, import.meta.url), { cache: 'no-store' }));
    }
    async function load() {
        catalog = readCatalog(await read(catalogPath));
        populate(presets, '프리셋 선택', catalog.presets);
        populate(lorebooks, '로어북 선택', catalog.lorebooks);
        return `프리셋 ${presets.options.length - 1}개 · 로어북 ${lorebooks.options.length - 1}개. 새 배포를 받으려면 위브 확장을 업데이트해 주세요.`;
    }
    async function savePreset() {
        const entry = catalog?.presets.find(item => !item.deleted && item.id === presets.value);
        if (!entry) throw Error('목록을 불러온 뒤 프리셋을 선택해 주세요.');
        const presetManager = manager();
        const preset = readPreset(await read(presetPath(entry.id, entry.version)));
        const name = availableName(entry.title, presetManager.getAllPresets(), '위브 프리셋');
        const previous = presetManager.getSelectedPreset();
        await presetManager.savePreset(name, preset);
        if (previous !== undefined && previous !== null) await presetManager.selectPreset(previous);
        return `“${name}” 버전 ${entry.version} 저장 완료.`;
    }
    jQuery(panel).on('inline-drawer-toggle', () => {
        const open = header.querySelector('.inline-drawer-icon').classList.contains('up');
        header.setAttribute('aria-expanded', String(open));
        if (open) {
            void canRestartWeaveKit().then(available => { kitRestartButton.hidden = !available; });
            if (!catalog) void run(load);
        }
    });
    loadButton.addEventListener('click', () => run(load));
    newButton.addEventListener('click', () => run(savePreset));
    lorebookButton.addEventListener('click', () => run(() => {
        const entry = catalog?.lorebooks.find(item => !item.deleted && item.id === lorebooks.value);
        if (!entry) throw Error('목록에서 로어북을 선택해 주세요.');
        return saveLorebook({ context, settings, entry, availableName, download: () => read(lorebookPath(entry.id, entry.version)) });
    }));
    kitButton.addEventListener('click', () => run(() => updateWeaveKit(context)));
    kitRestartButton.addEventListener('click', () => {
        if (!window.confirm('플러그인에 새 버전이 있으면 실리태번을 잠깐 재시작할까요?')) return;
        void run(() => updateWeaveKit(context, { restart: true, onStatus: message => { status.textContent = message; } }));
    });
    document.querySelector('#extensions_settings')?.append(panel);
}

jQuery(start);
