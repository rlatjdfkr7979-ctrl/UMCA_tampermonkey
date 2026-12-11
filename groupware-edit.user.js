// ==UserScript==
// @name         전자문서 링크 복사 + 붙임 번호 자동 부여
// @namespace    http://tampermonkey.net/
// @version      4.31
// @description  전자문서 링크/문서번호/본문 복사 + AI 일정 등록 프롬프트 복사 + 결재경로 문서정보 + 접수 확인 바로가기 + 외부 수신문서 최소 링크 + 첨부파일 붙임 번호 자동 부여 + 대용량 첨부 자동인증
// @match        http://10.10.11.20/*
// @match        https://extra.gdoc.go.kr/*
// @grant        GM_setClipboard
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @connect      extra.gdoc.go.kr
// @grant        unsafeWindow
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/rlatjdfkr7979-ctrl/UMCA_tampermonkey/main/groupware-edit.user.js
// @downloadURL  https://raw.githubusercontent.com/rlatjdfkr7979-ctrl/UMCA_tampermonkey/main/groupware-edit.user.js
// ==/UserScript==

(function () {
    'use strict';

    const win = unsafeWindow;
    const BASE = 'http://10.10.11.20';

    function delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    function hasBlockedTitle() {
        return document.title.includes('울산도시공사 그룹웨어.');
    }

    function htmlDecode(str) {
        const txt = document.createElement('textarea');
        txt.innerHTML = str || '';
        return txt.value;
    }

    function normalizeUrl(raw) {
        if (!raw) return null;
        return htmlDecode(raw).replace(/&amp;/g, '&');
    }

    function stripReturnUrlParam(rawUrl) {
        if (!rawUrl) return null;

        let url = normalizeUrl(rawUrl);

        const idx1 = url.indexOf('&RETURNURLPARAM=');
        const idx2 = url.indexOf('?RETURNURLPARAM=');

        let cutIdx = -1;
        if (idx1 !== -1) cutIdx = idx1;
        else if (idx2 !== -1) cutIdx = idx2;

        if (cutIdx !== -1) {
            url = url.substring(0, cutIdx);
        }

        return url.replace('?&', '?');
    }

    function getCurrentDocURLFromRInfo() {
        try {
            return stripReturnUrlParam(win.rInfo?.currentURL);
        } catch (e) {
            return null;
        }
    }

    function getParamFromUrl(name) {
        try {
            const raw = getCurrentDocURLFromRInfo() || location.href;
            const clean = stripReturnUrlParam(raw);
            const url = new URL(clean, location.origin);
            return url.searchParams.get(name);
        } catch (e) {
            return null;
        }
    }

    function getParam(name) {
        try {
            const p = win.rInfo?.parameterMap;

            if (p) {
                if (typeof p.get === 'function') {
                    const v = p.get(name);
                    if (v !== undefined && v !== null && v !== '') return v;
                } else if (p[name]) {
                    return p[name];
                }
            }
        } catch (e) {}

        try {
            if (name === 'APPRIDLIST' && win.rInfo?.apprMsgID) return win.rInfo.apprMsgID;
            if (name === 'APPRIDXID' && win.rInfo?.apprMsgID) return win.rInfo.apprMsgID;
            if (name === 'DRAFTSRC' && win.rInfo?.draftsrc) return win.rInfo.draftsrc;
            if (name === 'DRAFTSRCLIST' && win.rInfo?.draftsrc) return win.rInfo.draftsrc;
        } catch (e) {}

        return getParamFromUrl(name);
    }

    function isExternalReceiveDoc() {
        return getParam('DRAFTSRC') === '2' || getParam('DRAFTSRCLIST') === '2';
    }

    function getDocId() {
        try {
            const p = win.rInfo?.parameterMap;
            if (p?.get?.('APPRIDLIST')) return p.get('APPRIDLIST');
            if (p?.get?.('APPRIDXID')) return p.get('APPRIDXID');
            if (win.rInfo?.apprMsgID) return win.rInfo.apprMsgID;
        } catch (e) {}

        return getParam('APPRIDLIST') || getParam('APPRIDXID') || getParam('docid');
    }

    function getExternalReceiveShareURL() {
        const docId = getDocId();
        const apprId = getParam('APPRIDLIST') || docId;
        const apprIdxId = getParam('APPRIDXID') || docId;

        return `${BASE}/bms/fe/retrieveDoccrdInqire.act?APPRIDLIST=${encodeURIComponent(apprId)}&APPRIDXID=${encodeURIComponent(apprIdxId)}&DRAFTSRCLIST=2`;
    }

    function getShareURL() {
        const docId = getDocId();

        if (isExternalReceiveDoc()) {
            return getExternalReceiveShareURL();
        }

        if (docId) {
            return `${BASE}/jsp/call/docu_view.jsp?docid=${encodeURIComponent(docId)}`;
        }

        return stripReturnUrlParam(location.href);
    }

    function isBBSPage() {
        return location.href.includes('SLET=bbs.BBSMtrlRead.java');
    }

    function getBBSShareURL() {
        const current = new URL(location.href);
        const bmid = current.searchParams.get('BMID');
        if (bmid) {
            return `${current.origin}/servlet/HIServlet?SLET=bbs.BBSMtrlRead.java&BMID=${encodeURIComponent(bmid)}&popup=true&MET=LINK`;
        }
        current.searchParams.delete('_x');
        current.searchParams.delete('K');
        current.searchParams.delete('popup');
        return current.toString();
    }

    function getHwpFieldText(fieldName) {
        try {
            const fe = win.editor('editor1').GetFeEditor();
            const hwp = fe.hwpCtrl;
            return hwp.GetFieldText(fieldName) ?? '';
        } catch (e) {
            return '';
        }
    }

    function getDocumentRef() {
        const docNo = getHwpFieldText('문서번호');
        const date = getHwpFieldText('시행일자') || getHwpFieldText('결재완료일자');
        if (!docNo && !date) return null;
        return `${docNo}(${date})`;
    }

    function getBodyText() {
        return getHwpFieldText('본문');
    }

    function getTitleText() {
        return getHwpFieldText('결재제목').trim()
            || getHwpFieldText('제목').trim()
            || document.querySelector('header.doc_title .title')?.textContent?.trim()
            || '';
    }

    function getFullBodyText() {
        try {
            const hwp = win.editor('editor1').GetFeEditor().hwpCtrl;
            const raw = (hwp.GetTextFile('TEXT', '') || '').replace(/\r\n/g, '\n');
            if (!raw.trim()) return getBodyText();

            let body = raw;
            const title = getTitleText();
            if (title) {
                const titleIdx = body.indexOf(title);
                if (titleIdx !== -1) body = body.slice(titleIdx + title.length);
            }

            const sender = getHwpFieldText('발신명의').trim();
            if (sender) {
                const escaped = sender.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const senderMatch = body.match(new RegExp(`\\n\\s*${escaped}\\s*(?:\\n|$)`));
                if (senderMatch) body = body.slice(0, senderMatch.index);
            }

            const trimmed = body.trim();
            return trimmed || getBodyText();
        } catch (e) {
            return getBodyText();
        }
    }

    function buildAiCalendarPrompt(title, body, link) {
        return [
            '아래 문서 내용을 바탕으로 캘린더에 일정을 등록해줘.',
            '',
            '[등록 조건]',
            '- 일정 날짜: 문서 내용(표 포함)에 나오는 마감일(제출기한/기한 등)을 기준으로 하루 종일(All-day) 일정으로 등록해줘. (마감일이 여러 개인 경우 각 마감일별로 일정을 등록해줘.)',
            '- 일정 제목: 아래 [문서 제목]을 그대로 사용해줘.',
            '- 일정 내용(설명): 아래 [문서 본문]을 그대로 넣고, 가장 하단에 [문서 링크]를 포함해줘.',
            '',
            '[문서 제목]',
            title || '(제목 없음)',
            '',
            '[문서 본문]',
            body || '(본문 없음)',
            '',
            '[문서 링크]',
            link
        ].join('\n');
    }

    const GDOC_AUTH_KEY = 'umca_gdoc_auth';
    const GDOC_AUTH_TTL_MS = 60 * 1000;
    const GDOC_ORIGIN = 'https://extra.gdoc.go.kr';

    function findAllDeep(root, selector, result = []) {
        if (!root?.querySelectorAll) return result;
        result.push(...root.querySelectorAll(selector));
        for (const el of root.querySelectorAll('*')) {
            if (el.shadowRoot) findAllDeep(el.shadowRoot, selector, result);
        }
        return result;
    }

    function findHtmlLinkAttach() {
        const attaches = findAllDeep(document, 'fe-attach');
        return attaches.find(el => /\(link\)\.html$/i.test(el.name || ''))
            || attaches.find(el => /\.html?$/i.test(el.name || el.fileExtension || ''));
    }

    function gmRequest(options) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                timeout: 30000,
                ...options,
                onload: res => {
                    if (res.status >= 200 && res.status < 400) resolve(res);
                    else reject(new Error(`HTTP ${res.status}`));
                },
                onerror: err => reject(new Error(err?.error || '네트워크 오류')),
                ontimeout: () => reject(new Error('요청 시간 초과'))
            });
        });
    }

    function toFormBody(entries) {
        const params = new URLSearchParams();
        for (const [k, v] of entries) {
            if (k) params.append(k, v ?? '');
        }
        return params.toString();
    }

    async function readHtmlAttachForm(attach) {
        const blob = await attach.getBlob();
        if (!blob) throw new Error('첨부파일 내용을 읽지 못했습니다.');

        const html = await blob.text();
        const parsed = new DOMParser().parseFromString(html, 'text/html');
        const srcForm = parsed.querySelector('form[action]');
        if (!srcForm) throw new Error('대용량 첨부 인증 폼을 찾지 못했습니다.');

        const action = new URL(srcForm.getAttribute('action'), GDOC_ORIGIN).href;
        const hiddenInputs = Array.from(srcForm.querySelectorAll('input[type="hidden"]'))
            .map(inp => [inp.name, inp.value])
            .filter(([name]) => Boolean(name));
        return { action, hiddenInputs };
    }

    function openFormInNewTab(action, hiddenInputs, docNo) {
        GM_setValue(GDOC_AUTH_KEY, JSON.stringify({ docNo, ts: Date.now() }));

        const postForm = document.createElement('form');
        postForm.method = 'POST';
        postForm.action = action;
        postForm.target = '_blank';
        postForm.style.display = 'none';
        for (const [name, value] of hiddenInputs) {
            const inp = document.createElement('input');
            inp.type = 'hidden';
            inp.name = name;
            inp.value = value;
            postForm.appendChild(inp);
        }
        document.body.appendChild(postForm);
        postForm.submit();
        postForm.remove();
    }

    async function fetchBulkAttachList(attach, docNo) {
        const { action, hiddenInputs } = await readHtmlAttachForm(attach);

        // 1. 인증 페이지 HTML 로드 -> token 등 폼 필드 추출
        const loginPageRes = await gmRequest({
            method: 'POST',
            url: action,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            data: toFormBody(hiddenInputs)
        });
        const loginDoc = new DOMParser().parseFromString(loginPageRes.responseText, 'text/html');
        const logForm = loginDoc.getElementById('logForm') || loginDoc.querySelector('form');
        if (!logForm) throw new Error('인증 폼(#logForm)을 찾지 못했습니다.');

        const formEntries = Array.from(logForm.querySelectorAll('input[name]')).map(inp => [
            inp.name,
            inp.name === 'doc_create_no' ? docNo : inp.value
        ]);

        // 2. 문서생산번호 검증 요청
        const checkRes = await gmRequest({
            method: 'POST',
            url: `${GDOC_ORIGIN}/certReceive/loginCheck.do`,
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                Accept: 'application/json'
            },
            data: toFormBody([...formEntries, ['fn_success', 'fn_loginCheck']])
        });
        const checkData = JSON.parse(checkRes.responseText);
        if (!checkData?.resultMap?.actionUrl) {
            throw new Error('문서생산번호 인증 정보 확인에 실패했습니다.');
        }

        // 3. 세션 로그인 완료
        const secRes = await gmRequest({
            method: 'POST',
            url: new URL(checkData.resultMap.actionUrl, GDOC_ORIGIN).href,
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                Accept: 'application/json'
            },
            data: toFormBody([
                ...formEntries,
                ['j_username', checkData.resultMap.userId],
                ['j_password', checkData.resultMap.userPw],
                ['fn_success', 'fn_loginSuccess']
            ])
        });
        const secData = JSON.parse(secRes.responseText);
        if (secData?.loginCd !== 'S') {
            throw new Error('문서생산번호가 일치하지 않아 인증에 실패했습니다.');
        }

        // 4. 다운로드 목록 페이지 조회 및 파싱
        const listRes = await gmRequest({
            method: 'GET',
            url: `${GDOC_ORIGIN}/fileDownloadList/fileDownloadList.do`
        });
        const listDoc = new DOMParser().parseFromString(listRes.responseText, 'text/html');
        const files = [];
        listDoc.querySelectorAll('table tbody tr').forEach(tr => {
            const form = tr.querySelector('form[action*="downAttrFile"]');
            if (!form) return;
            const tds = tr.querySelectorAll('td');
            const fileUrl = form.querySelector('input[name="fileUrl"]')?.value || '';
            const fileName = form.querySelector('input[name="fileName"]')?.value || tds[0]?.textContent.trim() || '첨부파일';
            const fileSize = tds[1]?.textContent.trim() || '';
            const downAction = new URL(form.getAttribute('action') || '/sepDocSend/downAttrFile.do', GDOC_ORIGIN).href;
            if (fileUrl) files.push({ fileUrl, fileName, fileSize, action: downAction });
        });

        return { files, fallback: { action, hiddenInputs } };
    }

    async function downloadBulkAttachFile(file, btn) {
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ 0%';
        try {
            const res = await new Promise((resolve, reject) => {
                GM_xmlhttpRequest({
                    method: 'POST',
                    url: file.action,
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                    data: toFormBody([
                        ['fileUrl', file.fileUrl],
                        ['fileName', file.fileName]
                    ]),
                    responseType: 'blob',
                    timeout: 5 * 60 * 1000,
                    onprogress: e => {
                        if (e.lengthComputable && e.total > 0) {
                            btn.textContent = `⏳ ${Math.round((e.loaded / e.total) * 100)}%`;
                        }
                    },
                    onload: r => {
                        if (r.status >= 200 && r.status < 400 && r.response) resolve(r);
                        else reject(new Error(`HTTP ${r.status}`));
                    },
                    onerror: err => reject(new Error(err?.error || '다운로드 오류')),
                    ontimeout: () => reject(new Error('다운로드 시간 초과'))
                });
            });

            const blobUrl = URL.createObjectURL(res.response);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = file.fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
            btn.textContent = '✅ 완료';
        } catch (err) {
            console.error('[대용량 첨부 다운로드]', err);
            btn.textContent = '❌ 실패';
            setTimeout(() => { btn.textContent = origText; }, 2500);
        } finally {
            btn.disabled = false;
        }
    }

    function showBulkAttachDialog(attach, docNo) {
        const existing = document.getElementById('umca-bulk-attach-dialog');
        if (existing) existing.remove();

        const dialog = document.createElement('dialog');
        dialog.id = 'umca-bulk-attach-dialog';
        dialog.setAttribute('aria-labelledby', 'umca-bulk-attach-title');

        const style = document.createElement('style');
        style.textContent = `
            #umca-bulk-attach-dialog { box-sizing:border-box; width:min(680px,94vw); max-height:82vh;
                padding:0; border:0; border-radius:12px; color:#243247; background:#fff;
                box-shadow:0 12px 48px #0004; font:14px/1.6 sans-serif; overflow:auto; }
            #umca-bulk-attach-dialog::backdrop { background:#0006; }
            #umca-bulk-attach-dialog header { position:sticky; top:0; z-index:1; display:flex; align-items:center;
                justify-content:space-between; gap:12px; padding:16px 22px; background:#fff; border-bottom:1px solid #e2e8f0; }
            #umca-bulk-attach-dialog h2 { margin:0; font-size:18px; }
            #umca-bulk-attach-dialog .actions { display:flex; gap:8px; }
            #umca-bulk-attach-dialog button { padding:6px 14px; border:1px solid #cbd5e1;
                border-radius:6px; background:#f8fafc; color:#243247; cursor:pointer; font:inherit; font-size:13px; }
            #umca-bulk-attach-dialog button:hover:not(:disabled) { background:#edf3fa; }
            #umca-bulk-attach-dialog button:disabled { opacity:0.6; cursor:default; }
            #umca-bulk-attach-dialog button.primary { background:#d84315; border-color:#d84315; color:#fff; font-weight:600; }
            #umca-bulk-attach-dialog button.primary:hover:not(:disabled) { background:#bf360c; }
            #umca-bulk-attach-dialog .body { padding:16px 22px 22px; }
            #umca-bulk-attach-dialog .meta { margin:0 0 12px; color:#64748b; font-size:13px; }
            #umca-bulk-attach-dialog .file-list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:8px; }
            #umca-bulk-attach-dialog .file-item { display:flex; align-items:center; justify-content:space-between; gap:12px;
                padding:10px 14px; border:1px solid #e2e8f0; border-radius:8px; background:#f8fafc; }
            #umca-bulk-attach-dialog .file-info { min-width:0; flex:1; }
            #umca-bulk-attach-dialog .file-name { font-weight:600; word-break:break-all; }
            #umca-bulk-attach-dialog .file-size { font-size:12px; color:#64748b; }
            #umca-bulk-attach-dialog .status { padding:24px 8px; text-align:center; color:#475569; }
            #umca-bulk-attach-dialog .fallback { margin-top:14px; text-align:right; font-size:12px; color:#64748b; }
            #umca-bulk-attach-dialog .fallback button { padding:4px 10px; font-size:12px; margin-left:6px; }
        `;

        const header = document.createElement('header');
        const heading = document.createElement('h2');
        heading.id = 'umca-bulk-attach-title';
        heading.textContent = '📦 대용량 첨부파일 다운로드';

        const actions = document.createElement('div');
        actions.className = 'actions';
        const allBtn = document.createElement('button');
        allBtn.type = 'button';
        allBtn.className = 'primary';
        allBtn.textContent = '전체 다운로드';
        allBtn.disabled = true;

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.textContent = '닫기';
        closeBtn.addEventListener('click', () => dialog.close());
        actions.append(allBtn, closeBtn);
        header.append(heading, actions);

        const body = document.createElement('div');
        body.className = 'body';
        const meta = document.createElement('p');
        meta.className = 'meta';
        meta.textContent = `문서번호: ${docNo}`;
        const status = document.createElement('div');
        status.className = 'status';
        status.textContent = '⏳ 문서번호로 인증하고 다운로드 목록을 불러오는 중입니다...';
        body.append(meta, status);

        dialog.append(style, header, body);
        dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
        dialog.addEventListener('close', () => dialog.remove());
        document.body.appendChild(dialog);
        dialog.showModal();

        fetchBulkAttachList(attach, docNo)
            .then(({ files, fallback }) => {
                status.remove();
                if (!files.length) {
                    appendInfoMessage(body, '다운로드 가능한 별송파일이 없습니다.');
                } else {
                    const list = document.createElement('ul');
                    list.className = 'file-list';
                    const rowButtons = [];

                    for (const file of files) {
                        const li = document.createElement('li');
                        li.className = 'file-item';

                        const info = document.createElement('div');
                        info.className = 'file-info';
                        const nameEl = document.createElement('div');
                        nameEl.className = 'file-name';
                        nameEl.textContent = file.fileName;
                        const sizeEl = document.createElement('div');
                        sizeEl.className = 'file-size';
                        sizeEl.textContent = file.fileSize || '';
                        info.append(nameEl, sizeEl);

                        const dlBtn = document.createElement('button');
                        dlBtn.type = 'button';
                        dlBtn.className = 'primary';
                        dlBtn.textContent = '다운로드';
                        dlBtn.addEventListener('click', () => downloadBulkAttachFile(file, dlBtn));

                        rowButtons.push({ file, dlBtn });
                        li.append(info, dlBtn);
                        list.appendChild(li);
                    }
                    body.appendChild(list);

                    allBtn.disabled = false;
                    allBtn.addEventListener('click', async () => {
                        allBtn.disabled = true;
                        allBtn.textContent = '⏳ 다운로드 중...';
                        for (const { file, dlBtn } of rowButtons) {
                            await downloadBulkAttachFile(file, dlBtn);
                        }
                        allBtn.textContent = '✅ 전체 완료';
                        allBtn.disabled = false;
                    });
                }

                const fb = document.createElement('div');
                fb.className = 'fallback';
                fb.textContent = '목록이 보이지 않거나 직접 열어야 할 경우';
                const fbBtn = document.createElement('button');
                fbBtn.type = 'button';
                fbBtn.textContent = '새 창으로 열기';
                fbBtn.addEventListener('click', () => openFormInNewTab(fallback.action, fallback.hiddenInputs, docNo));
                fb.appendChild(fbBtn);
                body.appendChild(fb);
            })
            .catch(async err => {
                console.error('[대용량 첨부 자동인증]', err);
                status.textContent = `❌ 목록을 불러오지 못했습니다: ${err.message}`;
                try {
                    const { action, hiddenInputs } = await readHtmlAttachForm(attach);
                    const fb = document.createElement('div');
                    fb.className = 'fallback';
                    const fbBtn = document.createElement('button');
                    fbBtn.type = 'button';
                    fbBtn.textContent = '새 창으로 인증 열기';
                    fbBtn.addEventListener('click', () => openFormInNewTab(action, hiddenInputs, docNo));
                    fb.appendChild(fbBtn);
                    body.appendChild(fb);
                } catch (e) {}
            });
    }

    function openBulkAttachWithAutoAuth(btn) {
        const origLabel = '📦 대용량 첨부';
        const resetLater = (label) => {
            btn.textContent = label;
            setTimeout(() => { btn.textContent = origLabel; }, 2500);
        };

        const attach = findHtmlLinkAttach();
        if (!attach || typeof attach.getBlob !== 'function') {
            resetLater('❌ HTML 첨부 없음');
            return;
        }

        const docNo = getHwpFieldText('문서번호').trim();
        if (!docNo) {
            resetLater('❌ 문서번호 없음');
            return;
        }

        showBulkAttachDialog(attach, docNo);
    }

    function appendInfoMessage(container, message) {
        const p = document.createElement('p');
        p.textContent = message;
        container.appendChild(p);
    }

    const FLOW_STATUS = { partapprstatus_cancel: '회수/취소', partapprstatus_now: '진행중', partapprstatus_done: '완료' };
    const FLOW_VALID = { valid: '유효', revoked: '무효(회수됨)' };
    const FLOW_COMMENT_TYPE = { comment_type_recall: '회수의견' };

    function readFlow(hox) {
        if (!hox?.querySelectorAll) return [];
        const text = (node, selector) => node?.querySelector(selector)?.textContent.trim() ?? '';
        return Array.from(hox.querySelectorAll('approvalFlow > participant'), (p, index) => {
            const opinions = Array.from(p.querySelectorAll('*'))
                .filter(node => /comment|opinion/i.test(node.tagName) && node.querySelector('text'))
                .map(node => {
                    const type = node.getAttribute('type');
                    return {
                        type: FLOW_COMMENT_TYPE[type] ?? type ?? '',
                        text: text(node, 'text'),
                        date: text(node, 'date').replace('T', ' ')
                    };
                });
            const delegator = p.querySelector('delegator');
            const status = text(p, 'approvalStatus');
            const valid = text(p, 'validStatus');
            return {
                order: index + 1,
                type: text(p, 'displayApprovalType'),
                name: text(p, ':scope > name'),
                position: text(p, ':scope > position'),
                department: text(p, ':scope > department > name'),
                statusKey: status,
                status: FLOW_STATUS[status] ?? status,
                valid: FLOW_VALID[valid] ?? valid,
                revoked: valid === 'revoked',
                date: text(p, ':scope > date').replace('T', ' ').replace(/^1970.*/, ''),
                delegate: p.getAttribute('absent') === 'true'
                    ? (delegator?.textContent.trim().replace(/\s+/g, ' ') || '대결') : '',
                opinions
            };
        });
    }

    function flowToTsv(rows) {
        const header = ['순번', '구분', '이름', '직위', '부서', '상태', '유효', '일시', '대결', '의견'];
        const lines = rows.map(row => [row.order, row.type, row.name, row.position, row.department,
            row.status, row.valid, row.date, row.delegate,
            row.opinions.map(o => `[${o.type}] ${o.text} (${o.date})`).join(' / ')]
            .map(value => String(value).replace(/[\t\r\n]+/g, ' ')).join('\t'));
        return [header.join('\t'), ...lines].join('\n');
    }

    function renderFlow(container, rows) {
        if (!rows.length) {
            appendInfoMessage(container, '등록된 결재경로가 없습니다.');
            return;
        }

        const list = document.createElement('ol');
        list.className = 'flow';
        for (const row of rows) {
            const item = document.createElement('li');
            item.className = 'flow-item';
            const tone = row.statusKey === 'partapprstatus_done' ? 'done'
                : row.statusKey === 'partapprstatus_now' ? 'now'
                : row.statusKey === 'partapprstatus_cancel' ? 'cancel' : 'wait';
            item.classList.add(`flow-${tone}`);
            if (row.revoked) item.classList.add('flow-revoked');

            const step = document.createElement('span');
            step.className = 'flow-step';
            step.textContent = row.order;

            const body = document.createElement('div');
            body.className = 'flow-body';

            const head = document.createElement('div');
            head.className = 'flow-head';
            const type = document.createElement('span');
            type.className = 'flow-type';
            type.textContent = row.type || '—';
            const name = document.createElement('strong');
            name.textContent = row.name || '—';
            const sub = document.createElement('span');
            sub.className = 'flow-sub';
            sub.textContent = [row.position, row.department].filter(Boolean).join(' · ');
            head.append(type, name, sub);
            if (row.delegate) {
                const tag = document.createElement('span');
                tag.className = 'flow-tag';
                tag.textContent = `대결 ${row.delegate === '대결' ? '' : row.delegate}`.trim();
                head.appendChild(tag);
            }

            const meta = document.createElement('div');
            meta.className = 'flow-meta';
            const badge = document.createElement('span');
            badge.className = `flow-badge flow-badge-${tone}`;
            badge.textContent = row.status || '대기';
            meta.appendChild(badge);
            if (row.valid && row.revoked) {
                const valid = document.createElement('span');
                valid.className = 'flow-tag';
                valid.textContent = row.valid;
                meta.appendChild(valid);
            }
            const date = document.createElement('time');
            date.textContent = row.date || '—';
            meta.appendChild(date);

            body.append(head, meta);
            for (const opinion of row.opinions) {
                const quote = document.createElement('blockquote');
                quote.className = 'flow-opinion';
                if (opinion.type) {
                    const label = document.createElement('b');
                    label.textContent = opinion.type;
                    quote.appendChild(label);
                }
                quote.appendChild(document.createTextNode(opinion.text));
                if (opinion.date) {
                    const when = document.createElement('small');
                    when.textContent = opinion.date;
                    quote.appendChild(when);
                }
                body.appendChild(quote);
            }
            item.append(step, body);
            list.appendChild(item);
        }
        container.appendChild(list);
    }

    function renderReceiptInfo(container, node) {
        // 구조가 문서마다 달라 말단 항목의 태그명과 값을 그대로 나열한다.
        const leaves = Array.from(node.querySelectorAll('*'))
            .filter(el => !el.children.length && el.textContent.trim());
        if (!leaves.length) return false;
        const dl = document.createElement('dl');
        dl.className = 'receipt';
        for (const leaf of leaves) {
            const dt = document.createElement('dt');
            dt.textContent = leaf.tagName;
            const dd = document.createElement('dd');
            dd.textContent = leaf.textContent.trim();
            dl.append(dt, dd);
        }
        container.appendChild(dl);
        return true;
    }

    function showDocumentInfo() {
        const existing = document.getElementById('umca-document-info');
        if (existing) {
            existing.focus();
            return;
        }

        const dialog = document.createElement('dialog');
        dialog.id = 'umca-document-info';
        dialog.setAttribute('aria-labelledby', 'umca-document-info-title');
        const style = document.createElement('style');
        style.textContent = `
            #umca-document-info { box-sizing:border-box; width:min(820px,94vw); max-height:85vh;
                padding:0; border:0; border-radius:12px; color:#243247; background:#fff;
                box-shadow:0 12px 48px #0004; font:14px/1.6 sans-serif; overflow:auto; }
            #umca-document-info::backdrop { background:#0006; }
            #umca-document-info header { position:sticky; top:0; z-index:1; display:flex; align-items:center;
                justify-content:space-between; gap:16px; padding:16px 24px; background:#fff; border-bottom:1px solid #e2e8f0; }
            #umca-document-info h2 { margin:0; font-size:20px; }
            #umca-document-info .actions { display:flex; gap:8px; }
            #umca-document-info button { padding:6px 14px; border:1px solid #cbd5e1;
                border-radius:6px; background:#f8fafc; color:#243247; cursor:pointer; font:inherit; }
            #umca-document-info button:hover { background:#edf3fa; }
            #umca-document-info .body { padding:8px 24px 24px; }
            #umca-document-info h3 { display:flex; align-items:center; gap:8px; margin:20px 0 10px; font-size:15px; }
            #umca-document-info h3 small { font-weight:400; color:#64748b; }
            #umca-document-info .flow { list-style:none; margin:0; padding:0; }
            #umca-document-info .flow-item { position:relative; display:flex; gap:14px; padding:0 0 14px; }
            #umca-document-info .flow-item:not(:last-child)::before { content:''; position:absolute; left:13px;
                top:28px; bottom:0; width:2px; background:#dbe2ea; }
            #umca-document-info .flow-step { flex:none; width:28px; height:28px; border-radius:50%; background:#94a3b8;
                color:#fff; font-size:13px; font-weight:600; text-align:center; line-height:28px; z-index:1; }
            #umca-document-info .flow-done .flow-step { background:#2e8b57; }
            #umca-document-info .flow-now .flow-step { background:#1a6fd4; box-shadow:0 0 0 4px #1a6fd433; }
            #umca-document-info .flow-cancel .flow-step { background:#d9792b; }
            #umca-document-info .flow-body { flex:1; min-width:0; padding:8px 12px; border:1px solid #dbe2ea;
                border-radius:8px; background:#fff; }
            #umca-document-info .flow-now .flow-body { border-color:#1a6fd4; background:#f3f8ff; }
            #umca-document-info .flow-revoked .flow-body { background:#f8fafc; }
            #umca-document-info .flow-revoked .flow-head strong { text-decoration:line-through; color:#94a3b8; }
            #umca-document-info .flow-head { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 8px; }
            #umca-document-info .flow-type { padding:0 8px; border-radius:4px; background:#edf3fa; color:#3b5170; font-size:12px; }
            #umca-document-info .flow-sub { color:#64748b; font-size:13px; }
            #umca-document-info .flow-meta { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-top:4px;
                color:#64748b; font-size:12px; }
            #umca-document-info .flow-badge { padding:1px 9px; border-radius:12px; background:#edf1f5; color:#475569; font-size:12px; }
            #umca-document-info .flow-badge-done { background:#e5f5eb; color:#22663e; }
            #umca-document-info .flow-badge-now { background:#dbeafe; color:#1d4ed8; }
            #umca-document-info .flow-badge-cancel { background:#fff0e5; color:#9a4515; }
            #umca-document-info .flow-tag { padding:0 8px; border-radius:4px; background:#fef3c7; color:#92400e; font-size:12px; }
            #umca-document-info .flow-opinion { margin:8px 0 0; padding:6px 10px; border-left:3px solid #94a3b8;
                background:#f1f5f9; border-radius:0 6px 6px 0; white-space:pre-wrap; overflow-wrap:anywhere; }
            #umca-document-info .flow-opinion b { margin-right:8px; color:#9a4515; }
            #umca-document-info .flow-opinion small { display:block; margin-top:2px; color:#64748b; }
            #umca-document-info details { margin-top:16px; padding:8px 12px; border:1px solid #dbe2ea; border-radius:6px; }
            #umca-document-info summary { cursor:pointer; color:#52657c; }
            #umca-document-info .receipt { display:grid; grid-template-columns:max-content 1fr; gap:2px 14px; margin:8px 0 0; }
            #umca-document-info .receipt dt { color:#64748b; font-size:12px; }
            #umca-document-info .receipt dd { margin:0; overflow-wrap:anywhere; }
        `;
        dialog.appendChild(style);

        const header = document.createElement('header');
        const title = document.createElement('h2');
        title.id = 'umca-document-info-title';
        title.textContent = '문서정보';
        const actions = document.createElement('div');
        actions.className = 'actions';
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.textContent = '표 복사';
        copy.title = '엑셀에 붙여넣을 수 있는 형식으로 복사';
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = '닫기';
        close.addEventListener('click', () => dialog.close());
        actions.append(copy, close);
        header.append(title, actions);
        const body = document.createElement('div');
        body.className = 'body';
        dialog.append(header, body);

        dialog.addEventListener('close', () => dialog.remove(), { once: true });
        dialog.addEventListener('click', event => {
            if (event.target !== dialog) return;
            const rect = dialog.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right ||
                event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
        });

        const feMain = win.feMain;
        const orgRows = readFlow(feMain?.orgHox);
        const rows = readFlow(feMain?.hox);
        const hasOrg = !!feMain?.orgHox;

        function addSection(label, count) {
            const heading = document.createElement('h3');
            heading.textContent = label;
            if (count !== undefined) {
                const small = document.createElement('small');
                small.textContent = `${count}명`;
                heading.appendChild(small);
            }
            const content = document.createElement('div');
            body.append(heading, content);
            return content;
        }

        if (!feMain?.hox && !feMain?.orgHox) {
            appendInfoMessage(addSection('결재경로'), '문서정보를 아직 불러오지 못했습니다. 문서 로딩 후 다시 열어 주세요.');
        } else {
            if (hasOrg) renderFlow(addSection('원결재경로', orgRows.length), orgRows);
            renderFlow(addSection(hasOrg ? '수신부서 결재경로' : '결재경로', rows.length), rows);

            const receipt = feMain.orgHox?.querySelector('docInfo > content > receiptInfo');
            if (receipt) {
                const details = document.createElement('details');
                const summary = document.createElement('summary');
                summary.textContent = '수신처 정보';
                details.appendChild(summary);
                if (renderReceiptInfo(details, receipt)) body.appendChild(details);
            }
        }

        copy.addEventListener('click', () => {
            const parts = [];
            if (orgRows.length) parts.push(`[원결재경로]\n${flowToTsv(orgRows)}`);
            if (rows.length) parts.push(`[${hasOrg ? '수신부서 결재경로' : '결재경로'}]\n${flowToTsv(rows)}`);
            if (!parts.length) {
                copy.textContent = '복사할 내용 없음';
            } else {
                GM_setClipboard(parts.join('\n\n'));
                copy.textContent = '✅ 복사됨';
            }
            setTimeout(() => copy.textContent = '표 복사', 2000);
        });

        document.body.appendChild(dialog);
        dialog.showModal();
    }

    function createBBSButton() {
        if (document.getElementById('docBtnWrapper')) return;

        const wrapper = document.createElement('div');
        wrapper.id = 'docBtnWrapper';
        wrapper.style.cssText = 'position:fixed;top:10px;right:16px;z-index:9999;display:flex;flex-direction:row;gap:8px;';

        const btnBase = 'padding:7px 14px;color:white;border:none;border-radius:6px;font-size:13px;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,0.3);white-space:nowrap;';

        const shareBtn = document.createElement('button');
        shareBtn.textContent = '🔗 게시글 링크 복사';
        shareBtn.style.cssText = btnBase + 'background:#e65100;';
        shareBtn.addEventListener('click', () => {
            GM_setClipboard(getBBSShareURL());
            shareBtn.textContent = '✅ 복사됨!';
            setTimeout(() => shareBtn.textContent = '🔗 게시글 링크 복사', 2000);
        });

        wrapper.appendChild(shareBtn);
        document.body.appendChild(wrapper);
    }

    function attachAiCalendarTooltip(targetBtn) {
        let tooltip = null;

        const showTooltip = () => {
            if (!tooltip) {
                tooltip = document.createElement('div');
                tooltip.id = 'umca-ai-cal-tooltip';
                tooltip.style.cssText = [
                    'position:fixed',
                    'z-index:10000',
                    'max-width:320px',
                    'padding:10px 12px',
                    'border-radius:8px',
                    'background:#1f2937',
                    'color:#f9fafb',
                    'font-size:12px',
                    'line-height:1.5',
                    'box-shadow:0 6px 18px rgba(0,0,0,0.28)',
                    'pointer-events:none',
                    'white-space:normal'
                ].join(';');
                tooltip.innerHTML = [
                    '<div style="font-weight:700;margin-bottom:4px;color:#5eead4;">📅 AI 일정 등록 사용방법</div>',
                    '<div>1. 클릭하면 문서 <b>제목·본문·링크</b>와 등록 요청이 복사됩니다.</div>',
                    '<div>2. 캘린더 연동 AI에 그대로 <b>붙여넣기(Ctrl+V)</b> 하세요.</div>',
                    '<div>3. 본문의 <b>마감일</b>을 기준으로 <b>하루 종일</b> 일정이 등록됩니다.</div>'
                ].join('');
                document.body.appendChild(tooltip);
            }

            const rect = targetBtn.getBoundingClientRect();
            tooltip.style.display = 'block';
            const tipRect = tooltip.getBoundingClientRect();
            const left = Math.max(8, Math.min(rect.left, window.innerWidth - tipRect.width - 8));
            const top = rect.bottom + 8 + tipRect.height > window.innerHeight
                ? Math.max(8, rect.top - tipRect.height - 8)
                : rect.bottom + 8;
            tooltip.style.left = `${left}px`;
            tooltip.style.top = `${top}px`;
        };

        const hideTooltip = () => {
            if (tooltip) tooltip.style.display = 'none';
        };

        targetBtn.addEventListener('mouseenter', showTooltip);
        targetBtn.addEventListener('mouseleave', hideTooltip);
        targetBtn.addEventListener('focus', showTooltip);
        targetBtn.addEventListener('blur', hideTooltip);
    }

    function createCopyButton() {
        if (document.getElementById('docBtnWrapper')) return;

        const wrapper = document.createElement('div');
        wrapper.id = 'docBtnWrapper';
        wrapper.style.cssText = 'position:fixed;top:10px;right:16px;z-index:9999;display:flex;flex-direction:row;gap:8px;';

        const btnBase = 'padding:7px 14px;color:white;border:none;border-radius:6px;font-size:13px;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,0.3);white-space:nowrap;';

        const linkBtn = document.createElement('button');
        linkBtn.textContent = '🔗 링크 복사';
        linkBtn.style.cssText = btnBase + 'background:#1a6fd4;';
        linkBtn.addEventListener('click', () => {
            GM_setClipboard(getShareURL());
            linkBtn.textContent = '✅ 복사됨!';
            setTimeout(() => linkBtn.textContent = '🔗 링크 복사', 2000);
        });

        const docBtn = document.createElement('button');
        docBtn.textContent = '📋 문서번호 복사';
        docBtn.style.cssText = btnBase + 'background:#2e7d32;';
        docBtn.addEventListener('click', () => {
            const ref = getDocumentRef();
            if (!ref || ref === '()') {
                docBtn.textContent = '❌ 필드 없음';
                setTimeout(() => docBtn.textContent = '📋 문서번호 복사', 2000);
                return;
            }

            GM_setClipboard(ref);
            docBtn.textContent = '✅ 복사됨!';
            setTimeout(() => docBtn.textContent = '📋 문서번호 복사', 2000);
        });

        const bodyBtn = document.createElement('button');
        bodyBtn.textContent = '📄 본문 복사';
        bodyBtn.style.cssText = btnBase + 'background:#6a1b9a;';
        bodyBtn.addEventListener('click', () => {
            const body = getBodyText();
            if (!body || body.trim() === '') {
                bodyBtn.textContent = '❌ 본문 없음';
                setTimeout(() => bodyBtn.textContent = '📄 본문 복사', 2000);
                return;
            }

            GM_setClipboard(body);
            bodyBtn.textContent = '✅ 복사됨!';
            setTimeout(() => bodyBtn.textContent = '📄 본문 복사', 2000);
        });

        const aiCalBtn = document.createElement('button');
        aiCalBtn.type = 'button';
        aiCalBtn.textContent = '📅 AI일정등록';
        aiCalBtn.title = '클릭하여 AI 캘린더 등록용 프롬프트 복사 (AI에 붙여넣으면 마감일 기준 하루종일 일정 등록)';
        aiCalBtn.style.cssText = btnBase + 'background:#00897b;';
        aiCalBtn.addEventListener('click', () => {
            const title = getTitleText();
            const body = getFullBodyText().trim();
            if (!title && !body) {
                aiCalBtn.textContent = '❌ 내용 없음';
                setTimeout(() => aiCalBtn.textContent = '📅 AI일정등록', 2000);
                return;
            }

            const promptText = buildAiCalendarPrompt(title, body, getShareURL());
            GM_setClipboard(promptText);
            aiCalBtn.textContent = '✅ 복사됨!';
            setTimeout(() => aiCalBtn.textContent = '📅 AI일정등록', 2000);
        });
        attachAiCalendarTooltip(aiCalBtn);

        const infoBtn = document.createElement('button');
        infoBtn.type = 'button';
        infoBtn.textContent = 'ℹ️ 문서정보';
        infoBtn.style.cssText = btnBase + 'background:#37474f;';
        infoBtn.addEventListener('click', showDocumentInfo);

        wrapper.appendChild(infoBtn);
        wrapper.appendChild(linkBtn);
        wrapper.appendChild(docBtn);
        wrapper.appendChild(bodyBtn);
        wrapper.appendChild(aiCalBtn);

        // 메뉴 줄(공람/붙임문서/.../인쇄)의 기존 버튼 뒤에 같은 모양으로 이어 붙인다.
        // 메뉴가 그려지기 전에는 화면에 보이지 않게 두었다가, 그려지는 즉시 넣는다.
        function placeInMenu(slot) {
            const colors = new Map([[infoBtn, '#37474f'], [linkBtn, '#1a6fd4'], [docBtn, '#2e7d32'], [bodyBtn, '#6a1b9a'], [aiCalBtn, '#00897b']]);
            colors.forEach((color, btn) => {
                btn.className = 'btn';
                btn.style.cssText = `background:${color};color:#fff;border-color:${color};`;
            });
            // 기존 메뉴 줄 아래에 별도의 줄을 만들어 버튼을 둔다.
            slot.style.flexWrap = 'wrap';
            wrapper.style.cssText = 'display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;gap:4px;padding-top:8px;box-sizing:border-box;flex:0 0 100%;grid-column:1 / -1;width:100%;';
            [infoBtn, linkBtn, docBtn, bodyBtn, aiCalBtn].forEach(btn => wrapper.appendChild(btn));
            slot.appendChild(wrapper);
        }

        const existingSlot = document.querySelector('.menu-wrap');
        if (existingSlot) {
            placeInMenu(existingSlot);
            return;
        }

        wrapper.style.visibility = 'hidden';
        document.body.appendChild(wrapper);
        const startedAt = Date.now();
        const placeTimer = setInterval(() => {
            const slot = document.querySelector('.menu-wrap');
            if (slot) {
                clearInterval(placeTimer);
                placeInMenu(slot);
            } else if (Date.now() - startedAt > 20000) {
                clearInterval(placeTimer);
                wrapper.style.visibility = '';
            }
        }, 50);
    }

    function initCopyButtons() {
        let attempts = 0;

        const bootTimer = setInterval(() => {
            attempts++;

            if (!document.body) return;

            if (hasBlockedTitle()) {
                clearInterval(bootTimer);
                return;
            }

            if (isBBSPage()) {
                createBBSButton();
                clearInterval(bootTimer);
                return;
            }

            if (getDocId() || getCurrentDocURLFromRInfo()) {
                createCopyButton();
                initBulkAttachButton();
                clearInterval(bootTimer);
                return;
            }

            if (attempts >= 80) clearInterval(bootTimer);
        }, 500);
    }

    function tryInsertBulkAttachButton() {
        const attachShadow = document.querySelector('fe-attachbox')?.shadowRoot;
        if (!attachShadow) return false;
        if (attachShadow.getElementById('umca-bulk-attach-btn')) return true;

        const allSelect = attachShadow.querySelector('#allSelect');
        if (!allSelect?.parentElement) return false;
        if (!findHtmlLinkAttach()) return false;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'umca-bulk-attach-btn';
        btn.textContent = '📦 대용량 첨부';
        btn.style.cssText = 'margin:0 8px 0 0;padding:3px 10px;font-size:12px;font-weight:600;line-height:1.4;cursor:pointer;background:#d84315;color:#fff;border:none;border-radius:3px;white-space:nowrap;';
        btn.addEventListener('click', () => openBulkAttachWithAutoAuth(btn));

        allSelect.parentElement.insertBefore(btn, allSelect);
        return true;
    }

    function initBulkAttachButton() {
        if (tryInsertBulkAttachButton()) return;

        const startedAt = Date.now();
        const timer = setInterval(() => {
            if (tryInsertBulkAttachButton() || Date.now() - startedAt > 20000) {
                clearInterval(timer);
            }
        }, 300);
    }

    function isWritingPage() {
        return location.href.includes('retrieveDoccrdWritng.act');
    }

    async function runAutoPrefix() {
        const attachShadow = document.querySelector('fe-attachbox')?.shadowRoot;
        if (!attachShadow) {
            alert('첨부파일 영역을 찾을 수 없습니다.');
            return;
        }

        const feAttaches = attachShadow.querySelectorAll('fe-attach');
        if (feAttaches.length === 0) {
            alert('첨부파일이 없습니다.');
            return;
        }

        for (let i = 0; i < feAttaches.length; i++) {
            const s = feAttaches[i].shadowRoot;
            if (!s) continue;

            const fullName = s.querySelector('a#file-name')?.textContent.trim();
            if (!fullName) continue;

            if (/^붙임\d+\.\s/.test(fullName)) continue;

            const modifyBtn = s.querySelector('button.file-modify');
            const confirmBtn = s.querySelector('button.file-modify-confirm');
            const input = s.querySelector('input.basic_input');

            if (!modifyBtn || !confirmBtn || !input) continue;

            const dotIdx = fullName.lastIndexOf('.');
            const baseName = dotIdx !== -1 ? fullName.substring(0, dotIdx) : fullName;

            modifyBtn.click();
            await delay(300);

            input.value = `붙임${i + 1}. ${baseName}`;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            await delay(300);

            confirmBtn.click();
            await delay(300);
        }

        console.log('[붙임 자동 부여] 완료');
    }

    function insertPrefixButton() {
        if (document.getElementById('btn-auto-prefix')) return;

        const attachShadow = document.querySelector('fe-attachbox')?.shadowRoot;
        if (!attachShadow) return;

        const attachBar = attachShadow.querySelector('.attach-bar.top');
        if (!attachBar) return;

        const btn = document.createElement('button');
        btn.id = 'btn-auto-prefix';
        btn.textContent = '붙임 번호 자동 부여';
        btn.style.cssText = `
            margin: 0 0 0 8px;
            padding: 3px 10px;
            font-size: 12px;
            cursor: pointer;
            background: #4a7edc;
            color: #fff;
            border: none;
            border-radius: 3px;
        `;

        btn.addEventListener('click', runAutoPrefix);
        attachBar.appendChild(btn);

        const dedupeBtn = document.createElement('button');
        dedupeBtn.id = 'btn-dedupe-name';
        dedupeBtn.textContent = '중복 파일명 제거';
        dedupeBtn.style.cssText = btn.style.cssText;
        dedupeBtn.addEventListener('click', runDedupeNames);
        attachBar.appendChild(dedupeBtn);
    }

    // 파일명 끝의 (1), (2) 같은 중복 표시를 제거한다. 확장자는 유지한다.
    async function runDedupeNames() {
        const attachShadow = document.querySelector('fe-attachbox')?.shadowRoot;
        if (!attachShadow) {
            alert('첨부파일 영역을 찾을 수 없습니다.');
            return;
        }

        const feAttaches = attachShadow.querySelectorAll('fe-attach');
        if (feAttaches.length === 0) {
            alert('첨부파일이 없습니다.');
            return;
        }

        for (const fe of feAttaches) {
            const s = fe.shadowRoot;
            if (!s) continue;

            const fullName = s.querySelector('a#file-name')?.textContent.trim();
            if (!fullName) continue;

            const dotIdx = fullName.lastIndexOf('.');
            const baseName = dotIdx !== -1 ? fullName.substring(0, dotIdx) : fullName;
            const newBase = baseName.replace(/\s*\(\d+\)$/, '');
            if (newBase === baseName || !newBase) continue;

            const modifyBtn = s.querySelector('button.file-modify');
            const confirmBtn = s.querySelector('button.file-modify-confirm');
            const input = s.querySelector('input.basic_input');
            if (!modifyBtn || !confirmBtn || !input) continue;

            modifyBtn.click();
            await delay(300);

            input.value = newBase;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            await delay(300);

            confirmBtn.click();
            await delay(300);
        }

        console.log('[중복 파일명 제거] 완료');
    }

    // 첨부 행마다 위/아래 이동 버튼을 붙인다. 이동은 페이지 자체의 순서 버튼(#upBtn/#downBtn)을 그대로 쓰되,
    // 그 버튼이 "체크된 첨부"를 옮기므로 이 행만 체크한 상태로 클릭한 뒤 체크 상태를 복원한다.
    // 페이지 쪽에서 hox 순서 반영과 다운로드 방지 처리가 함께 수행된다.
    function moveAttachRow(shadow, li, dir) {
        const items = Array.from(shadow.querySelectorAll('fe-attach')).map(fe => ({
            fe,
            cb: fe.shadowRoot?.querySelector('input[type="checkbox"]')
        }));
        const target = li.querySelector('fe-attach');
        const moveBtn = shadow.querySelector(dir === 'up' ? '#upBtn' : '#downBtn');
        if (!moveBtn || items.some(item => !item.cb)) {
            alert('첨부파일 체크박스 또는 순서 버튼을 찾을 수 없습니다.');
            return;
        }

        // 이동 애니메이션(FLIP): 이동 전 위치를 기록해 두고, 이동 후 이전 위치에서 제자리로 미끄러지게 한다.
        const rows = Array.from(shadow.querySelectorAll('.attach-list li'));
        const before = new Map(rows.map(row => [row, row.getBoundingClientRect().top]));

        const saved = items.map(item => item.cb.checked);
        const setChecked = (item, checked) => {
            if (item.cb.checked !== checked) item.cb.click();
        };
        items.forEach(item => setChecked(item, item.fe === target));
        moveBtn.click();
        items.forEach((item, i) => setChecked(item, saved[i]));

        rows.forEach(row => {
            const dy = before.get(row) - row.getBoundingClientRect().top;
            if (!dy || !row.animate) return;
            row.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
                { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
        });
        li.animate([{ backgroundColor: '#dbeafe' }, { backgroundColor: 'transparent' }],
            { duration: 900, easing: 'ease-out' });
    }

    const MOVE_ICONS = {
        up: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 8 5.5l5 5"/></svg>',
        down: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5.5l5 5 5-5"/></svg>'
    };
    const MOVE_CSS = `
        .umca-move { display:inline-flex; align-items:center; gap:2px; margin:0 6px 0 2px; vertical-align:middle; }
        .umca-move button { display:inline-flex; align-items:center; justify-content:center; width:20px; height:20px;
            padding:0; border:0; border-radius:50%; background:transparent; color:#94a3b8; cursor:pointer;
            transition:background .15s, color .15s, transform .1s; }
        .umca-move button:hover { background:#e0eaff; color:#1d4ed8; }
        .umca-move button:active { transform:scale(.85); }
    `;

    // 위/아래 버튼은 각 첨부 행(fe-attach)의 shadow DOM 안, 체크박스 바로 옆에 둔다.
    // fe-attach가 나중에 렌더링되거나 다시 그려질 수 있어 자체 shadow root도 감시한다.
    const moveObserved = new WeakSet();
    function placeMoveButtons(shadow, li, fe) {
        const root = fe.shadowRoot;
        if (!root) return false;
        if (!moveObserved.has(root)) {
            moveObserved.add(root);
            new MutationObserver(() => placeMoveButtons(shadow, li, fe)).observe(root, { childList: true, subtree: true });
        }
        if (root.querySelector('.umca-move')) return true;
        const cb = root.querySelector('input[type="checkbox"]');
        if (!cb) return false;

        if (!root.querySelector('style.umca-move-style')) {
            const style = document.createElement('style');
            style.className = 'umca-move-style';
            style.textContent = MOVE_CSS;
            root.appendChild(style);
        }
        const box = document.createElement('span');
        box.className = 'umca-move';
        [['up', '위로'], ['down', '아래로']].forEach(([dir, title]) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.title = title;
            btn.innerHTML = MOVE_ICONS[dir];
            btn.addEventListener('click', e => {
                e.stopPropagation();
                e.preventDefault();
                moveAttachRow(shadow, fe.closest('li') || li, dir);
            });
            box.appendChild(btn);
        });
        (cb.closest('.form, label') || cb).after(box);
        return true;
    }

    function addRowMoveButtons(shadow) {
        shadow.querySelectorAll('.attach-list li').forEach(li => {
            const fe = li.querySelector('fe-attach');
            if (fe) placeMoveButtons(shadow, li, fe);
        });
    }

    function initRowMoveButtons(shadow) {
        let timer = null;
        new MutationObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(() => addRowMoveButtons(shadow), 100);
        }).observe(shadow, { childList: true, subtree: true });
        addRowMoveButtons(shadow);
    }

    function initPrefixButton() {
        let attempts = 0;

        const timer = setInterval(() => {
            attempts++;

            const attachShadow = document.querySelector('fe-attachbox')?.shadowRoot;
            if (attachShadow?.querySelector('.attach-bar.top')) {
                insertPrefixButton();
                initRowMoveButtons(attachShadow);
                clearInterval(timer);
                return;
            }

            if (attempts >= 40) clearInterval(timer);
        }, 500);
    }

    function initApprovalBoxConfirm() {
        const confirmSelector = '.popup_window > .footer #btnVerify';
        const routeSelector = '.popup_window > .tab_area .tab_bundle > button[target="#flowInfo"]';

        function syncConfirmButton() {
            const routeButton = document.querySelector(routeSelector);
            const original = document.querySelector(confirmSelector);
            if (!routeButton || !original) return;

            let shortcut = document.getElementById('umca-approval-confirm');
            if (!shortcut) {
                shortcut = document.createElement('button');
                shortcut.id = 'umca-approval-confirm';
                shortcut.type = 'button';
                shortcut.className = 'btn btn-primary';
                shortcut.textContent = '확인';
                shortcut.title = '선택한 결재정보 확인 (하단 확인 버튼과 동일)';
                shortcut.style.cssText = 'margin-left:12px;vertical-align:middle;';
                shortcut.addEventListener('click', () => {
                    const current = document.querySelector(confirmSelector);
                    if (current && !current.matches(':disabled') && current.getAttribute('aria-disabled') !== 'true') {
                        current.click();
                    }
                });
            }
            if (routeButton.nextElementSibling !== shortcut) routeButton.after(shortcut);
            const disabled = original.matches(':disabled') || original.getAttribute('aria-disabled') === 'true';
            if (shortcut.disabled !== disabled) shortcut.disabled = disabled;
        }

        // 화면 로딩과 탭 전환 중 DOM이 바뀌어도 위치 및 활성 상태를 맞춘다.
        const observer = new MutationObserver(syncConfirmButton);
        observer.observe(document.body, {
            childList: true, subtree: true, attributes: true,
            attributeFilter: ['disabled', 'aria-disabled']
        });
        syncConfirmButton();
        window.addEventListener('pagehide', () => observer.disconnect(), { once: true });
    }

    // 문서 목록 표: 각 행에 "문서번호(등록일)호" 복사 버튼 추가
    function initListCopyButtons() {
        function headerIndex(table, label) {
            const ths = table.querySelectorAll('thead th');
            for (let i = 0; i < ths.length; i++) {
                if (ths[i].textContent.trim() === label) return i;
            }
            return -1;
        }

        // 기안/결재완료 목록(문서번호 열 없음): 목록 조회 응답(JSON)에서 apprID별 문서번호를 보관
        const draftDocs = new Map();
        function captureDraftList(text) {
            try {
                const rows = JSON.parse(text).paginationInfo.rows;
                rows.forEach(r => {
                    const m = String(r.approvalDate || '').match(/(\d{4})-(\d{2})-(\d{2})/);
                    if (!r.apprID) return;
                    draftDocs.set(r.apprID, {
                        ref: r.docRegNo && m ? `${r.docRegNo}(${m[1]}. ${+m[2]}. ${+m[3]}.)호` : '',
                        draftSrc: String(r.draftSrc ?? ''),
                        preview: String(r.previewData ?? '')
                    });
                });
            } catch (e) { /* 다른 형식의 응답은 무시 */ }
        }
        // 목록 화면마다 주소가 달라도 paginationInfo.rows 형식의 응답이면 모두 수집
        const xhrProto = win.XMLHttpRequest.prototype;
        const origOpen = xhrProto.open;
        xhrProto.open = function () {
            this.addEventListener('load', () => {
                if (this.responseType && this.responseType !== 'text') return;
                const text = this.responseText;
                if (typeof text !== 'string' || !text.includes('"paginationInfo"')) return;
                captureDraftList(text);
                addButtons();
            });
            return origOpen.apply(this, arguments);
        };

        function createCopyButton(text, icon = '📋', className = 'umca-ref-copy') {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = className;
            btn.textContent = icon;
            btn.title = `${text} 복사`;
            btn.style.cssText = 'margin-left:4px;padding:0 4px;border:1px solid #2e7d32;border-radius:4px;background:#fff;cursor:pointer;font-size:12px;';
            btn.addEventListener('click', e => {
                e.stopPropagation();
                e.preventDefault();
                GM_setClipboard(text);
                btn.textContent = '✅';
                setTimeout(() => btn.textContent = icon, 1500);
            });
            return btn;
        }

        // 목록 응답의 previewData(본문 앞부분)를 말풍선으로 보여준다. 서식 문서 등은 값이 비어 있어 버튼을 붙이지 않는다.
        let openFor = null;
        function closePreview() {
            document.getElementById('umca-preview-pop')?.remove();
        }
        document.addEventListener('click', closePreview);
        document.addEventListener('keydown', e => { if (e.key === 'Escape') closePreview(); });

        function createPreviewButton(title, previewHtml) {
            const text = new DOMParser()
                .parseFromString(previewHtml.replace(/<br\s*\/?>/gi, '\n'), 'text/html')
                .body.textContent.replace(/[ \t]+\n/g, '\n').trim();
            if (!text) return null;

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'umca-preview';
            btn.textContent = '👁';
            btn.title = '내용 미리보기';
            btn.style.cssText = 'margin-left:4px;padding:0 4px;border:1px solid #6a1b9a;border-radius:4px;background:#fff;cursor:pointer;font-size:12px;';
            btn.addEventListener('click', e => {
                e.stopPropagation();
                e.preventDefault();
                const wasOpen = openFor === btn && !!document.getElementById('umca-preview-pop');
                closePreview();
                if (wasOpen) return;
                openFor = btn;

                const pop = document.createElement('div');
                pop.id = 'umca-preview-pop';
                pop.style.cssText = 'position:fixed;z-index:99999;box-sizing:border-box;max-width:480px;max-height:60vh;overflow:auto;padding:12px 14px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#243247;box-shadow:0 6px 24px #0003;font:13px/1.6 sans-serif;white-space:pre-wrap;';
                pop.addEventListener('click', ev => ev.stopPropagation());
                const heading = document.createElement('strong');
                heading.textContent = title;
                pop.append(heading, document.createTextNode(`\n\n${text}`));
                document.body.appendChild(pop);

                const rect = btn.getBoundingClientRect();
                pop.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - pop.offsetWidth - 8))}px`;
                const below = rect.bottom + 6;
                pop.style.top = `${below + pop.offsetHeight > window.innerHeight ? Math.max(8, rect.top - pop.offsetHeight - 6) : below}px`;
            });
            return btn;
        }

        // 외부 접수문서(draftSrc 2)는 문서 화면의 getExternalReceiveShareURL과 같은 형식의 링크를 사용
        function createLinkButton(apprId) {
            const id = encodeURIComponent(apprId);
            const url = draftDocs.get(apprId)?.draftSrc === '2'
                ? `${BASE}/bms/fe/retrieveDoccrdInqire.act?APPRIDLIST=${id}&APPRIDXID=${id}&DRAFTSRCLIST=2`
                : `${BASE}/jsp/call/docu_view.jsp?docid=${id}`;
            return createCopyButton(url, '🔗', 'umca-link-copy');
        }

        // 버튼은 제목 칸 오른쪽에 줄어들지 않는 묶음으로 두고, 제목은 칸 너비에 맞춰 말줄임 처리해서
        // 칼럼이 좁아도 버튼이 잘리지 않게 한다.
        function getButtonHost(container) {
            let host = container.querySelector(':scope > .umca-actions');
            if (host) return host;
            container.style.cssText += ';display:flex;align-items:center;min-width:0;';
            const subject = container.querySelector('a.subject');
            if (subject) subject.style.cssText += ';flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
            host = document.createElement('span');
            host.className = 'umca-actions';
            host.style.cssText = 'display:inline-flex;flex:none;align-items:center;white-space:nowrap;';
            container.appendChild(host);
            return host;
        }

        const ROW_CHECKBOX = 'input[name="docinfo"], input.chkBms';

        // 행별 PDF 다운로드: 해당 행만 체크한 상태로 페이지의 파일 저장 모듈을 호출한 뒤 체크 상태를 복원
        function downloadRowPdf(tr) {
            const target = tr.querySelector(ROW_CHECKBOX);
            if (!target) return;
            const boxes = Array.from(document.querySelectorAll(ROW_CHECKBOX));
            // 목록 영역 ID는 행의 제목/문서정보 링크 onclick('lstArea_xxx')에서 얻는다. 화면마다 다를 수 있음
            const areaSrc = tr.querySelector('a.subject, a.ico_preview');
            const areaId = ((areaSrc?.getAttribute('onclick') || '').match(/\(\s*'(\w+)'/) || [])[1] || 'lstArea_bms';
            if (typeof win.randomPassword !== 'function') {
                win.randomPassword = function (len) {
                    len = len || 16;
                    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
                    const buf = new Uint32Array(len);
                    win.crypto.getRandomValues(buf);
                    let out = '';
                    for (let i = 0; i < len; i++) out += chars[buf[i] % chars.length];
                    return out;
                };
            }
            const saved = boxes.map(b => b.checked);
            boxes.forEach(b => { b.checked = (b === target); });
            try {
                win.apprCommon_bms.doCallFileManager(
                    areaId, win.HCLTAPP_FILESAVE,
                    false, false, false, false, true, // PDF
                    'doc'
                );
            } catch (err) {
                console.error('PDF 다운로드 실패', err);
                alert('PDF 다운로드 호출에 실패했습니다. 콘솔을 확인하세요.');
            }
            setTimeout(() => boxes.forEach((b, i) => { b.checked = saved[i]; }), 1500);
        }

        function addPdfButtons() {
            if (!win.apprCommon_bms || typeof win.apprCommon_bms.doCallFileManager !== 'function') return;
            document.querySelectorAll('tbody tr').forEach(tr => {
                if (tr.querySelector('.umca-pdf-download') || !tr.querySelector(ROW_CHECKBOX)) return;
                const container = tr.querySelector('td .title');
                if (!container) return;
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'umca-pdf-download';
                btn.textContent = 'PDF';
                btn.title = 'PDF 다운로드';
                btn.style.cssText = 'margin-left:4px;padding:0 5px;border:1px solid #90a4ae;border-radius:3px;background:#eceff1;color:#455a64;cursor:pointer;font:bold 10px/16px Arial,sans-serif;letter-spacing:.3px;';
                btn.addEventListener('click', e => {
                    e.stopPropagation();
                    e.preventDefault();
                    downloadRowPdf(tr);
                });
                getButtonHost(container).appendChild(btn);
            });
        }

        function addButtons() {
            addPdfButtons();
            document.querySelectorAll('table').forEach(table => {
                const docIdx = headerIndex(table, '문서번호');
                const dateIdx = headerIndex(table, '등록일');
                if (docIdx < 0 || dateIdx < 0) return;

                table.querySelectorAll('tbody tr').forEach(tr => {
                    const docCell = tr.children[docIdx];
                    const dateCell = tr.children[dateIdx];
                    if (!docCell || !dateCell) return;

                    const docNo = docCell.textContent.trim();
                    const m = dateCell.textContent.trim().match(/(\d{4})-(\d{2})-(\d{2})/);
                    if (!docNo || !m) return;
                    const text = `${docNo}(${m[1]}. ${+m[2]}. ${+m[3]}.)호`;

                    if (!tr.querySelector('.umca-ref-copy')) {
                        const titleDiv = tr.querySelector('td .title');
                        (titleDiv ? getButtonHost(titleDiv) : docCell).appendChild(createCopyButton(text));
                    }
                });
            });

            // 표 종류와 상관없이 제목 링크(a.subject)마다 링크 버튼을 붙인다.
            // 문서 ID는 제목 링크, 없으면 같은 행의 체크박스 id(chkBms_<apprID>)나 문서정보 링크 onclick에서 얻고,
            // 문서 종류는 목록 응답에서 얻는다.
            if (!draftDocs.size) return;
            document.querySelectorAll('a.subject').forEach(subject => {
                const row = subject.closest('tr');
                const apprId = (subject.id.match(/^titleBms_(\w+)/) ||
                    (subject.getAttribute('onclick') || '').match(/'(JHOMS\w+)'/) ||
                    (row?.querySelector('input.chkBms')?.id || '').match(/^chkBms_(\w+)/) ||
                    (row?.querySelector('a.ico_preview')?.getAttribute('onclick') || '').match(/'(JHOMS\w+)'/) || [])[1];
                const info = apprId && draftDocs.get(apprId);
                const container = subject.closest('.title') || subject.parentElement;
                if (!info || !container || container.querySelector('.umca-link-copy')) return;

                // 문서번호 열이 있는 표는 위에서 처리하므로, 없는 표에서만 응답의 문서번호를 사용
                const tr = subject.closest('tr');
                const table = tr && tr.closest('table');
                const hasRefColumns = table && headerIndex(table, '문서번호') >= 0 && headerIndex(table, '등록일') >= 0;
                if (info.ref && !hasRefColumns && !container.querySelector('.umca-ref-copy')) {
                    getButtonHost(container).appendChild(createCopyButton(info.ref));
                }
                getButtonHost(container).appendChild(createLinkButton(apprId));
                const previewBtn = createPreviewButton(subject.title || subject.textContent.trim(), info.preview);
                if (previewBtn) getButtonHost(container).appendChild(previewBtn);
            });
        }

        // 제목 열 너비를 가장 긴 제목(+버튼)에 딱 맞춘다. TITLE_MIN_WIDTH~TITLE_MAX_WIDTH 범위 안에서 늘거나 줄어든다.
        const TITLE_MIN_WIDTH = 200;
        const TITLE_MAX_WIDTH = 1100;
        function widenTitleColumns() {
            let changed = false;
            document.querySelectorAll('table').forEach(table => {
                const idx = headerIndex(table, '제목');
                if (idx < 0) return;
                const th = table.querySelectorAll('thead th')[idx];
                const col = table.querySelectorAll('colgroup col')[idx];
                if (!th || !col) return;
                // 숨겨진 표(다른 탭 등)는 너비가 0으로 측정되어 열이 잘못 줄어들므로 건너뛴다.
                if (!table.offsetParent || !table.getBoundingClientRect().width) return;
                // 처음 측정한 원래 제목 열 너비를 기억해 그 아래로는 줄이지 않는다.
                if (!table.dataset.umcaTitleBase) table.dataset.umcaTitleBase = String(Math.round(th.getBoundingClientRect().width));
                const baseWidth = Number(table.dataset.umcaTitleBase) || 0;

                let needed = 0;
                table.querySelectorAll('tbody tr').forEach(tr => {
                    const box = tr.children[idx]?.querySelector('.title');
                    if (!box) return;
                    // 셀 안쪽 여백 = 셀 너비 - 내용 상자 너비, 자식은 마진까지 포함해서 정확히 합산
                    const cell = tr.children[idx];
                    let w = cell.getBoundingClientRect().width - box.getBoundingClientRect().width + 2;
                    Array.from(box.children).forEach(el => {
                        const cs = getComputedStyle(el);
                        const width = el.classList.contains('subject') ? el.scrollWidth : el.getBoundingClientRect().width;
                        w += width + (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0);
                    });
                    needed = Math.max(needed, w);
                });
                if (!needed) return;
                needed = Math.max(TITLE_MIN_WIDTH, baseWidth, Math.min(Math.ceil(needed), TITLE_MAX_WIDTH));

                // 페이지를 넘겨 제목이 짧아지면 다시 줄어들도록 늘리기/줄이기 모두 맞춘다.
                const current = th.getBoundingClientRect().width;
                if (Math.abs(needed - current) <= 1) return;
                const delta = needed - current;
                col.style.width = th.style.width = `${needed}px`;
                const tableWidth = table.getBoundingClientRect().width + delta;
                table.style.width = table.style.minWidth = `${tableWidth}px`;
                changed = true;
            });
            // 열 크기 조절 핸들(JColResizer) 위치를 다시 맞추도록 리사이즈 이벤트를 알린다.
            if (changed) win.dispatchEvent(new Event('resize'));
        }

        let timer = null;
        const observer = new MutationObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(() => { addButtons(); widenTitleColumns(); }, 200);
        });
        observer.observe(document.body, { childList: true, subtree: true });
        addButtons();
        widenTitleColumns();
    }

    function initExtraGdocAutoAuth() {
        if (!location.pathname.includes('/certReceive/login.do')) return;

        let payload = null;
        try {
            const raw = GM_getValue(GDOC_AUTH_KEY, null);
            if (!raw) return;
            payload = JSON.parse(raw);
        } catch (e) {
            return;
        }

        if (!payload?.docNo || !payload?.ts || (Date.now() - payload.ts) > GDOC_AUTH_TTL_MS) {
            GM_deleteValue(GDOC_AUTH_KEY);
            return;
        }

        GM_deleteValue(GDOC_AUTH_KEY);

        const startedAt = Date.now();
        const timer = setInterval(() => {
            const input = document.getElementById('doc_create_no');
            if (input && typeof win.fn_login === 'function') {
                clearInterval(timer);
                input.value = payload.docNo;
                win.fn_login();
            } else if (Date.now() - startedAt > 10000) {
                clearInterval(timer);
            }
        }, 100);
    }

    function main() {
        if (location.hostname === 'extra.gdoc.go.kr') {
            if (document.body) initExtraGdocAutoAuth();
            else document.addEventListener('DOMContentLoaded', initExtraGdocAutoAuth, { once: true });
            return;
        }

        const startList = () => initListCopyButtons();
        if (document.body) startList();
        else document.addEventListener('DOMContentLoaded', startList, { once: true });

        if (location.pathname === '/bms/fe/approvalBox.html') {
            if (document.body) {
                initApprovalBoxConfirm();
            } else {
                document.addEventListener('DOMContentLoaded', initApprovalBoxConfirm, { once: true });
            }
        } else if (isWritingPage()) {
            if (document.body) {
                initPrefixButton();
            } else {
                document.addEventListener('DOMContentLoaded', initPrefixButton);
            }
        } else {
            initCopyButtons();
        }
    }

    main();

})();
