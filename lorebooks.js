import { defaultRepository, readLorebook, responseJson } from './docs/protocol.js';

const source = defaultRepository.toLowerCase();

export async function saveLorebook({ context, settings, entry, download, availableName }) {
    await context.updateWorldInfoList();
    const names = context.getWorldInfoNames();
    const read = async name => responseJson(await fetch('/api/worldinfo/get', {
        method: 'POST',
        headers: context.getRequestHeaders(),
        body: JSON.stringify({ name }),
        cache: 'no-store',
    }));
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
    if (!existing) await context.updateWorldInfoList();
    const name = existing || availableName(entry.title, context.getWorldInfoNames(), '위브 로어북');
    const saved = { ...book, extensions: { ...book.extensions, weave: { repository: source, id: entry.id, version: entry.version } } };
    await context.saveWorldInfo(name, saved, true);
    if (JSON.stringify(await read(name)) !== JSON.stringify(saved)) throw Error('실리에서 로어북 저장을 확인하지 못했어요.');
    (settings.lorebooks ??= {})[entry.id] = name;
    context.saveSettingsDebounced();

    if (existing) return `“${name}” 로어북 버전 ${entry.version} 업데이트 완료.`;
    await context.updateWorldInfoList();
    const selector = document.querySelector('#world_info');
    const option = selector && Array.from(selector.options).find(item => item.text === name);
    if (!option) return `“${name}” 로어북을 저장했어요. 실리의 세계 정보 탭에서 전역으로 활성화할 수 있어요.`;
    option.selected = true;
    jQuery(selector).trigger('change');
    return `“${name}” 로어북을 저장하고 모든 채팅에 활성화했어요.`;
}
