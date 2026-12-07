const officialRemote = /^(?:https:\/\/github\.com\/|git@github\.com:)chatsi-svg\/-weave-kit(?:\.git)?\/?$/i;
const extensionNames = new Set(['-weave-kit', 'weave-kit']);

export async function updateWeaveKit(context) {
    const post = (path, body = {}) => fetch(path, {
        method: 'POST',
        headers: context.getRequestHeaders(),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90000),
    });
    const discover = await fetch('/api/extensions/discover', { cache: 'no-store' });
    if (!discover.ok) throw Error('실리태번에서 설치된 확장 목록을 읽지 못했어요.');
    const extensions = (await discover.json()).filter(entry =>
        ['local', 'global'].includes(entry.type) && entry.name?.startsWith('third-party/') &&
        extensionNames.has(entry.name.slice('third-party/'.length).toLowerCase()));
    if (!extensions.length) {
        const message = '위브키트가 없어요. 사용하려면 확장 → 확장 설치에서 위브키트를 받아 주세요.';
        globalThis.toastr?.info(message, '위브키트 설치 안내');
        return message;
    }
    let target;
    for (const entry of extensions) {
        const candidate = { extensionName: entry.name.slice('third-party/'.length), global: entry.type === 'global' };
        const check = await post('/api/extensions/version', candidate);
        if (check.ok && officialRemote.test((await check.json()).remoteUrl)) {
            target = candidate;
            break;
        }
    }
    if (!target) throw Error('공식 GitHub 주소로 설치된 위브키트 확장을 찾지 못했어요.');

    const update = await post('/api/extensions/update', target);
    if (!update.ok) throw Error(`위브키트 확장 업데이트 실패 (HTTP ${update.status}). 실리태번의 확장 관리와 서버 로그를 확인해 주세요.`);
    const result = await update.json();
    const extensionStatus = result.isUpToDate ? '확장은 최신 상태예요.' : '확장 업데이트 완료. 새로고침하면 적용돼요.';
    try {
        const plugin = await post('/api/plugins/weave-kit/update');
        if (plugin.status === 403) return `${extensionStatus} 서버 플러그인은 실리 관리자 계정으로 갱신할 수 있어요.`;
        if (plugin.status === 404) return `${extensionStatus} 서버에서 최신 위브키트 설치기를 한 번 실행하고 재시작해 주세요.`;
        if (!plugin.ok) return `${extensionStatus} 서버 플러그인 업데이트 실패 (HTTP ${plugin.status}). 서버 로그를 확인해 주세요.`;
        const server = await plugin.json();
        if (server.restartRequired) return `${extensionStatus} 서버 플러그인이 내려받아졌어요. 실리태번 서버를 재시작해 주세요.`;
        if (server.status === 'current') return `${extensionStatus} 서버 플러그인도 최신 상태예요.`;
        return `${extensionStatus} 서버에서 최신 위브키트 설치기를 한 번 실행하고 재시작해 주세요.`;
    } catch {
        return `${extensionStatus} 서버 플러그인 응답을 확인하지 못했어요. 다시 확인해 주세요.`;
    }
}
