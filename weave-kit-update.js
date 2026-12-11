const officialRemote = /^(?:https:\/\/github\.com\/|git@github\.com:)chatsi-svg\/-weave-kit(?:\.git)?\/?$/i;
const extensionNames = new Set(['-weave-kit', 'weave-kit']);
const pluginApi = '/api/plugins/weave-kit';

async function restartStatus() {
    const status = await fetch(`${pluginApi}/restart/status`, { cache: 'no-store', signal: AbortSignal.timeout(2500) });
    if (!status.ok) return null;
    return status.json();
}

async function restartWeaveKit(post, onStatus) {
    const response = await post(`${pluginApi}/restart`);
    if (!response.ok) return '플러그인 파일은 갱신됐지만 재시작은 완료되지 않았어요. 구형 서버 플러그인을 쓰는 경우 서버를 한 번 직접 재시작해야 새 자동 재시작 기능이 적용돼요.';
    const started = await response.json();
    if (started.status === 'current') return '실리태번은 이미 새 플러그인을 실행 중이에요.';
    if (started.status !== 'restarting' || !started.bootId) return '재시작 요청을 확인하지 못했어요.';
    onStatus('실리태번 재시작 중…');
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 1500));
        try {
            const status = await restartStatus();
            if (status?.bootId && status.bootId !== started.bootId &&
                status.runningDigest && status.runningDigest === status.installedDigest &&
                (!started.expectedDigest || status.runningDigest === started.expectedDigest) &&
                status.features?.includes('virtual-lore')) {
                if (status.outletRecall?.installed && !status.outletRecall.ready) {
                    return '서버 플러그인은 갱신됐지만 예산 관리기의 아웃렛 Jev 호환 적용에 실패했어요. 서버 로그를 확인해 주세요.';
                }
                window.location.reload();
                return '실리태번 재시작 완료.';
            }
        } catch {
            // The connection can drop until SillyTavern is back.
        }
    }
    return '실리태번이 다시 켜졌는지 확인하지 못했어요. 실행 상태를 확인한 뒤 새로고침해 주세요.';
}

export async function updateWeaveKit(context, { restart = true, onStatus = () => {} } = {}) {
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
        const plugin = await post(`${pluginApi}/update`);
        if (plugin.status === 403) return `${extensionStatus} 서버 플러그인은 실리 관리자 계정으로 갱신할 수 있어요.`;
        if (plugin.status === 404) return `${extensionStatus} 서버에서 최신 위브키트 설치기를 한 번 실행하고 재시작해 주세요.`;
        if (!plugin.ok) return `${extensionStatus} 서버 플러그인 업데이트 실패 (HTTP ${plugin.status}). 서버 로그를 확인해 주세요.`;
        const server = await plugin.json();
        if (server.restartRequired) {
            if (restart) return `${extensionStatus} ${await restartWeaveKit(post, onStatus)}`;
            return `${extensionStatus} 서버 플러그인이 내려받아졌어요. 실리태번을 재시작해 주세요.`;
        }
        if (server.status === 'current') {
            const status = await restartStatus();
            if (!status?.runningDigest || status.runningDigest !== status.installedDigest || !status.features?.includes('virtual-lore')) {
                return `${extensionStatus} 실행 중인 서버에 새 기능이 반영됐는지 확인하지 못했어요. 서버를 한 번 직접 재시작한 뒤 다시 확인해 주세요.`;
            }
            if (status.outletRecall?.installed && !status.outletRecall.ready) {
                return `${extensionStatus} 예산 관리기의 아웃렛 Jev 호환 적용에 실패했어요. 서버 로그를 확인해 주세요.`;
            }
            return `${extensionStatus} 실행 중인 서버 플러그인까지 최신 상태를 확인했어요. 브라우저를 새로고침하세요.`;
        }
        return `${extensionStatus} 서버에서 최신 위브키트 설치기를 한 번 실행하고 재시작해 주세요.`;
    } catch {
        return `${extensionStatus} 서버 플러그인 응답을 확인하지 못했어요. 다시 확인해 주세요.`;
    }
}
