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
    const panel = document.createElement('details');
    panel.className = 'weave-panel';
    panel.innerHTML = `<summary><span aria-hidden="true">🧶</span> 위브</summary>
        <label>위브세트 GitHub 저장소 <input placeholder="소유자/저장소" data-repo></label>
        <button type="button" class="menu_button" data-load>목록 불러오기</button>
        <label>프리셋 <select data-preset></select></label>
        <button type="button" class="menu_button" data-new>새 프리셋으로 가져오기</button>
        <label>가져온 사본 <select data-copy></select></label>
        <button type="button" class="menu_button" data-update>가져온 프리셋 업데이트</button>
        <button type="button" class="menu_button" data-kit>위브키트 업데이트</button>
        <p role="status"></p>`;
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
