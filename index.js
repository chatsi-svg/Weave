import { catalogPath, presetPath, repositoryPattern, readCatalog, readPreset, responseJson } from './docs/protocol.js';
import { updateWeaveKit } from './weave-kit-update.js';

const context = SillyTavern.getContext();
const settings = context.extensionSettings.weave ??= { repository: '' };
const fold = name => name.normalize('NFKC').toLocaleLowerCase();
const marker = preset => preset?.extensions?.weave;

function presetName(title, names) {
    const cleaned = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 90).replace(/[. ]+$/, '');
    const base = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned) ? `위브 ${cleaned}` : cleaned || '위브 프리셋';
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
                <label>위브세트 GitHub 저장소 <input class="text_pole" placeholder="소유자/저장소" data-repo></label>
                <button type="button" class="menu_button" data-load>목록 불러오기</button>
            </div>
            <div class="weave-row">
                <label>프리셋 <select data-preset></select></label>
                <label>가져온 사본 <select data-copy></select></label>
            </div>
            <div class="weave-row">
                <button type="button" class="menu_button" data-new>새 프리셋으로 가져오기</button>
                <button type="button" class="menu_button" data-update>가져온 프리셋 업데이트</button>
            </div>
            <button type="button" class="menu_button" data-kit>위브키트 업데이트</button>
            <details>
                <summary>위브키트 서버 플러그인 첫 설정 · 서버 재시작</summary>
                <p>구형 플러그인을 쓰는 서버는 관리자가 실리태번 설치 폴더에서 아래 명령을 한 번 실행해 주세요.</p>
                <label>Windows PowerShell
                    <textarea class="text_pole" rows="2" readonly>npx.cmd -y https://github.com/chatsi-svg/-weave-kit/archive/cdea3c41cf018444c83b4ebf188207fb60be8490.tar.gz</textarea>
                </label>
                <label>Linux · macOS · Termux
                    <textarea class="text_pole" rows="2" readonly>npx -y https://github.com/chatsi-svg/-weave-kit/archive/cdea3c41cf018444c83b4ebf188207fb60be8490.tar.gz</textarea>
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
    jQuery(panel).on('inline-drawer-toggle', () => {
        header.setAttribute('aria-expanded', String(header.querySelector('.inline-drawer-icon').classList.contains('up')));
    });
    const repository = panel.querySelector('[data-repo]');
    const presets = panel.querySelector('[data-preset]');
    const copies = panel.querySelector('[data-copy]');
    const status = panel.querySelector('[role=status]');
    const loadButton = panel.querySelector('[data-load]');
    const newButton = panel.querySelector('[data-new]');
    const updateButton = panel.querySelector('[data-update]');
    const kitButton = panel.querySelector('[data-kit]');
    const buttons = [loadButton, newButton, updateButton, kitButton];
    let entries = [];
    let loadedRepository = '';
    repository.value = settings.repository;

    const manager = () => {
        const result = context.getPresetManager('openai');
        if (!result) throw Error('실리태번의 Chat Completion 프리셋 관리자를 열 수 없어요.');
        return result;
    };
    const selected = () => entries.find(entry => entry.id === presets.value);
    const findCopies = (entry, presetManager) => {
        const { presets: records, preset_names: names } = presetManager.getPresetList();
        return presetManager.getAllPresets().flatMap(name => {
            const saved = marker(records[names[name]]);
            return saved?.repository === loadedRepository && saved?.id === entry?.id && saved.copyId
                ? [{ name, ...saved }] : [];
        });
    };
    function showCopies() {
        copies.replaceChildren(new Option('사본 선택', ''));
        const entry = selected();
        if (!entry) return;
        for (const copy of findCopies(entry, manager())) {
            copies.add(new Option(`${copy.name} · 버전 ${copy.version}`, copy.name));
        }
    }
    function invalidate() {
        entries = [];
        loadedRepository = '';
        presets.replaceChildren(new Option('프리셋 선택', ''));
        copies.replaceChildren(new Option('사본 선택', ''));
    }
    async function run(action) {
        buttons.forEach(button => { button.disabled = true; });
        repository.disabled = true;
        status.textContent = '처리 중…';
        try { status.textContent = await action(); }
        catch (error) { status.textContent = error.message; }
        finally {
            buttons.forEach(button => { button.disabled = false; });
            repository.disabled = false;
        }
    }
    async function read(path) {
        return responseJson(await fetch(`https://raw.githubusercontent.com/${loadedRepository}/main/${path}`, { cache: 'no-store' }));
    }
    async function load() {
        const source = repository.value.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/i, '');
        invalidate();
        if (!repositoryPattern.test(source)) throw Error('GitHub 저장소 주소를 확인해 주세요.');
        loadedRepository = source.toLowerCase();
        entries = readCatalog(await read(catalogPath)).presets.filter(entry => !entry.deleted);
        for (const entry of entries) presets.add(new Option(`${entry.title} · 버전 ${entry.version} · ${entry.id.slice(0, 8)}`, entry.id));
        settings.repository = source;
        context.saveSettingsDebounced();
        return `${entries.length}개 프리셋을 찾았어요.`;
    }
    async function save(updating) {
        const entry = selected();
        if (!entry) throw Error('목록을 불러온 뒤 프리셋을 선택해 주세요.');
        const presetManager = manager();
        const copy = updating && findCopies(entry, presetManager).find(candidate => candidate.name === copies.value);
        if (updating && !copy) throw Error('이 위브세트에서 가져온 사본을 선택해 주세요.');
        if (copy && copy.version >= entry.version) return '이미 최신 버전이에요.';
        if (copy && !window.confirm(`“${copy.name}”을 버전 ${entry.version}(으)로 덮어쓸까요?`)) return '업데이트를 취소했어요.';
        const preset = readPreset(await read(presetPath(entry.id, entry.version)));
        const name = copy?.name ?? presetName(entry.title, presetManager.getAllPresets());
        preset.extensions = { ...preset.extensions, weave: {
            repository: loadedRepository,
            id: entry.id,
            copyId: copy?.copyId ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''),
            version: entry.version,
        }};
        await presetManager.savePreset(name, preset);
        showCopies();
        return `“${name}” 버전 ${entry.version} 저장 완료.`;
    }
    repository.addEventListener('input', invalidate);
    presets.addEventListener('change', showCopies);
    loadButton.addEventListener('click', () => run(load));
    newButton.addEventListener('click', () => run(() => save(false)));
    updateButton.addEventListener('click', () => run(() => save(true)));
    kitButton.addEventListener('click', () => run(() => updateWeaveKit(context)));
    document.querySelector('#extensions_settings')?.append(panel);
}

jQuery(start);
