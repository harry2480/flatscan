import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { PageIssue } from '@/imaging/types';
import { hrefTo } from '@/lib/router';
import { cn } from '@/lib/utils';
import { curveEdit } from '@/stores/curve';
import { usesServer } from '@/stores/server-access';
import { editPages } from '@/storage/pages';
import { cutMessage, needsCheck, openIssues } from '@/storage/review';
import type { IssueKind, PageRecord } from '@/storage/types';
import { applyEdit, retryWithLowerQuality } from '@/stores/processing';
import { saving } from '@/stores/save-failure';
import { Note, TwoColumns, WarningText } from './controls';
import { type Book, useSettings } from './hooks';
import { ServerCurveButton } from './server-curve-button';
import { Icon } from './icon';
import { openPageHref } from './page-links';

function Panel({ children, plain = false }: { children: ReactNode; plain?: boolean }) {
	return (
		<div
			className={cn(
				'flex flex-none flex-col gap-2 rounded-[14px] p-3',
				plain ? 'bg-card' : 'bg-warning-bg',
			)}
		>
			{children}
		</div>
	);
}

const resolve = (page: PageRecord, kind: IssueKind) =>
	saving(() =>
		editPages([page.id], (p) => ({ resolvedIssues: [...p.resolvedIssues, kind] }), {
			rerender: false,
		}),
	);

const restart = (page: PageRecord) => applyEdit([page.id], () => ({ maxSideOverride: null }));

/** 次に確認が必要なページ。最後まで見たら先頭から探す */
function nextToCheck({ pages }: Book, page: PageRecord): PageRecord | undefined {
	const at = pages.findIndex((p) => p.id === page.id);
	return [...pages.slice(at + 1), ...pages.slice(0, at)].find(needsCheck);
}

function FingerPanel({
	page,
	issue,
}: {
	page: PageRecord;
	issue: Extract<PageIssue, { kind: 'finger' }>;
}) {
	if (page.repairState === 'review') {
		return (
			<Panel>
				<p className="text-[13px] leading-[1.7] text-warning">
					点線の中は、周りの色で埋めたものです。隠れていた文字は戻りません。元の本と見比べてください。
				</p>
				<TwoColumns>
					<Button
						variant="outline"
						onClick={() =>
							void applyEdit([page.id], () => ({
								repairMask: [],
								repairedImageId: null,
								repairState: 'none',
							}))
						}
					>
						元に戻す
					</Button>
					<Button
						onClick={() =>
							void saving(() =>
								editPages([page.id], () => ({ repairState: 'accepted' }), { rerender: false }),
							)
						}
					>
						この結果を使う
					</Button>
				</TwoColumns>
			</Panel>
		);
	}
	return (
		<Panel>
			<WarningText>
				{issue.overText ? '指が文字にかかっているようです' : '指が写っているようです'}
			</WarningText>
			<TwoColumns>
				<Button
					variant="outline"
					onClick={() =>
						void saving(() =>
							editPages([page.id], () => ({ repairState: 'kept' }), { rerender: false }),
						)
					}
				>
					このまま
				</Button>
				<Button
					onClick={() =>
						void applyEdit([page.id], () => ({
							repairMask: issue.dots,
							repairedImageId: null,
							repairState: 'review',
						}))
					}
				>
					消してみる
				</Button>
			</TwoColumns>
		</Panel>
	);
}

function CurveIssuePanel({
	page,
	issue,
}: {
	page: PageRecord;
	issue: Extract<PageIssue, { kind: 'curve' }>;
}) {
	const server = usesServer(useSettings(), 'curve');
	return (
		<Panel>
			<WarningText>
				{issue.reason === 'model'
					? '画像を直すAIを読み込めず、ゆがみを直せませんでした'
					: 'ゆがみを自動で直せませんでした'}
			</WarningText>
			<Note>
				ほかの補正は終わっています。「ゆがみ」で手でも直せます。
				{!server && '設定でサーバーを選ぶと、サーバーのAIでも直せます。'}
			</Note>
			<TwoColumns>
				<Button
					variant="outline"
					onClick={() =>
						// 今の画像は補正なしで作ってあるため、作り直さない
						void saving(() =>
							editPages(
								[page.id],
								(p) => ({
									correctionParameters: { ...p.correctionParameters, autoCurve: 0 },
									issues: p.issues.filter(({ kind }) => kind !== 'curve'),
								}),
								{ rerender: false },
							),
						)
					}
				>
					このまま
				</Button>
				<Button onClick={() => void applyEdit([page.id], (p) => curveEdit(p, {}))}>
					もう一度試す
				</Button>
			</TwoColumns>
			{server && <ServerCurveButton page={page} />}
		</Panel>
	);
}

function OpenIssue({
	page,
	issue,
	position,
}: {
	page: PageRecord;
	issue: PageIssue;
	position: number;
}) {
	const at = { bookId: page.projectId, pageId: page.id };
	switch (issue.kind) {
		case 'finger':
			return <FingerPanel page={page} issue={issue} />;
		case 'cut':
			return (
				<Panel>
					<WarningText>{cutMessage(issue)}</WarningText>
					<p className="text-[13px] leading-[1.7]">
						写っていない部分は直せません。撮り直すと、同じ{position}ページ目に入ります。
					</p>
					<TwoColumns>
						<Button variant="outline" onClick={() => void resolve(page, 'cut')}>
							このまま
						</Button>
						<Button asChild>
							<a href={hrefTo.capture({ bookId: page.projectId, replace: page.id })}>
								<Icon name="camera" />
								撮り直す
							</a>
						</Button>
					</TwoColumns>
				</Panel>
			);
		case 'frame':
			return (
				<Panel>
					<WarningText>ページの枠を見つけられませんでした</WarningText>
					<TwoColumns>
						<Button variant="outline" onClick={() => void resolve(page, 'frame')}>
							このまま
						</Button>
						<Button asChild>
							<a href={hrefTo.page(at.bookId, at.pageId, 'crop')}>四隅を合わせる</a>
						</Button>
					</TwoColumns>
				</Panel>
			);
		case 'split':
			return (
				<Panel>
					<WarningText>左右のページの境目がはっきりしません</WarningText>
					<TwoColumns>
						<Button variant="outline" onClick={() => void resolve(page, 'split')}>
							このまま
						</Button>
						<Button asChild>
							<a href={hrefTo.page(at.bookId, at.pageId, 'crop')}>分割位置を決める</a>
						</Button>
					</TwoColumns>
				</Panel>
			);
		case 'curve':
			return <CurveIssuePanel page={page} issue={issue} />;
		case 'failed':
			return (
				<Panel>
					<WarningText>
						{issue.reason === 'memory'
							? 'メモリが足りず、処理できませんでした'
							: issue.reason === 'broken'
								? '画像が壊れているため、処理できませんでした'
								: '処理できませんでした'}
					</WarningText>
					<Note>元の画像は残っています。</Note>
					<TwoColumns>
						<Button variant="outline" onClick={() => void restart(page)}>
							もう一度試す
						</Button>
						{issue.reason === 'broken' ? (
							<Button asChild>
								<a href={hrefTo.capture({ bookId: page.projectId, replace: page.id })}>撮り直す</a>
							</Button>
						) : (
							<Button onClick={() => void retryWithLowerQuality([page.id])}>画質を下げる</Button>
						)}
					</TwoColumns>
				</Panel>
			);
	}
}

/** 確認が必要な点を 1 つずつ示す。確認し終わったら、次に確認するページへ案内する */
export function IssuePanel({ book, page }: { book: Book; page: PageRecord }) {
	const [issue] = openIssues(page);
	if (issue) {
		const position = book.pages.findIndex((p) => p.id === page.id) + 1;
		return <OpenIssue page={page} issue={issue} position={position} />;
	}
	if (page.repairState !== 'accepted' && page.repairState !== 'kept') return null;
	const next = nextToCheck(book, page);
	return (
		<Panel plain>
			<div className="flex items-center justify-between text-sm">
				<span>{page.repairState === 'kept' ? '指を残したままにします' : '指を消しました'}</span>
				<Button
					variant="ghost"
					className="underline"
					onClick={() =>
						void applyEdit([page.id], () => ({
							repairMask: [],
							repairedImageId: null,
							repairState: 'none',
						}))
					}
				>
					取り消す
				</Button>
			</div>
			{next && (
				<Button asChild>
					<a href={openPageHref(next)}>次の確認ページへ</a>
				</Button>
			)}
		</Panel>
	);
}
