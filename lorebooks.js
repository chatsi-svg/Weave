import { defaultRepository, readLorebook, responseJson } from './docs/protocol.js';

export async function saveLorebook({ context, settings, entry, download, availableName }) {
    const source = defaultRepository.toLowerCase();
    const headers = context.getRequestHeaders();
    const listNames = async () => {
        const data = await responseJson(await fetch('/api/settings/get', {
            method: 'POST', headers, body: '{}', cache: 'no-store',
        }));
        if (!Array.isArray(data.world_names)) throw Error('실리에서 로어북 목록을 읽지 못했어요.');
        return data.world_names;
    };
    const names = await listNames();
    const read = async name => {
        const response = await fetch('/api/worldinfo/get', {
            method: 'POST',
            headers,
            body: JSON.stringify({ name }),
            cache: 'no-store',
        });
        return response.status === 404 ? null : responseJson(response);
    };
    const matches = book => book?.extensions?.weave?.repository === source && book.extensions.weave.id === entry.id;
    const remembered = settings.lorebooks?.[entry.id];
    let existing = names.includes(remembered) && matches(await read(remembered)) ? remembered : '';
    if (!existing) {
        const found = [];
        for (let offset = 0; offset < names.length; offset += 8) {
            const batch = await Promise.all(names.slice(offset, offset + 8).map(async name => matches(await read(name)) ? name : ''));
            found.push(...batch.filter(Boolean));
        }
        if (found.length > 1) throw Error('같은 고유번호를 가진 로어북이 여러 개 있어 자동으로 덮어쓸 수 없어요.');
        existing = found[0] ?? '';
    }
    if (existing && !window.confirm(`“${existing}” 로어북에 버전 ${entry.version}의 내용을 덮어씁니다. 실리에서 직접 수정한 내용도 교체돼요.`)) {
        return '로어북 업데이트를 취소했어요.';
    }
    const book = readLorebook(await download());
    if (existing && !matches(await read(existing))) throw Error('로어북이 바뀌었어요. 다시 시도해 주세요.');
    const name = existing || availableName(entry.title, await listNames(), '위브 로어북');
    const saved = { ...book, extensions: { ...book.extensions, weave: { repository: source, id: entry.id, version: entry.version } } };
    await context.saveWorldInfo(name, saved, true);
    const stored = await read(name);
    if (!matches(stored) || stored.extensions.weave.version !== entry.version ||
        JSON.stringify(stored.entries) !== JSON.stringify(saved.entries)) {
        throw Error('실리에서 로어북 저장을 확인하지 못했어요.');
    }
    (settings.lorebooks ??= {})[entry.id] = name;
    context.saveSettingsDebounced();

    await context.updateWorldInfoList();
    if (existing) return `“${name}” 로어북 버전 ${entry.version} 업데이트 완료.`;
    const selector = document.querySelector('#world_info');
    const option = selector && Array.from(selector.options).find(item => item.text === name);
    if (!option) return `“${name}” 로어북은 서버에 저장됐어요. 실리를 새로고침한 뒤 월드 인포 목록을 확인해 주세요.`;
    option.selected = true;
    jQuery(selector).trigger('change');
    return `“${name}” 로어북을 저장하고 모든 채팅에 활성화했어요.`;
}
