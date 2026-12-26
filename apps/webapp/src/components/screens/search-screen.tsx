import { useLiveQuery } from 'dexie-react-hooks';
import { useDeferredValue, useState } from 'react';
import { Note, SearchField } from '@/components/parts/controls';
import { ListFrame } from '@/components/parts/frame';
import { hrefTo } from '@/lib/router';
import { searchText } from '@/storage/search';

export function SearchScreen() {
	const [query, setQuery] = useState('');
	const deferred = useDeferredValue(query);
	const hits = useLiveQuery(() => searchText(deferred), [deferred]);
	return (
		<ListFrame title="本の中を検索" active="search" back={{ href: hrefTo.home(), label: '‹ 本棚' }}>
			<SearchField
				label="本の文字を検索"
				placeholder="言葉を入力"
				value={query}
				onChange={setQuery}
				className="h-11 text-base"
				autoFocus
			/>
			<div role="status">
				<Note>{query.trim() ? `${hits?.length ?? 0}件` : '本に書かれた言葉で探せます'}</Note>
			</div>
			{hits?.map((hit) => (
				<a
					key={hit.pageId}
					href={hrefTo.page(hit.projectId, hit.pageId)}
					className="flex flex-none flex-col gap-1 rounded-[14px] bg-card px-3.5 py-3"
				>
					<span className="text-[13px] text-muted-foreground">
						{hit.bookName}・{hit.pageNumber}ページ
					</span>
					<span className="text-sm leading-[1.7]">
						{hit.before}
						<mark className="bg-warning-bg font-bold">{hit.match}</mark>
						{hit.after}
					</span>
				</a>
			))}
			<Note className="text-xs">
				文字の読み取りが終わった本だけが対象です。読み取りの誤りがあると見つからないことがあります。
			</Note>
		</ListFrame>
	);
}
