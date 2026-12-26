import { useState } from 'react';
import { cn } from '@/lib/utils';
import { updateProject } from '@/storage/library';
import type { Project } from '@/storage/types';
import { saving } from '@/stores/save-failure';

/** その場で編集できる本の名前。空にしたら元の名前に戻す */
export function BookTitle({ project, className }: { project: Project; className?: string }) {
	const [draft, setDraft] = useState<string | null>(null);
	const commit = () => {
		const name = draft?.trim();
		setDraft(null);
		if (name && name !== project.name) void saving(() => updateProject(project.id, { name }));
	};
	return (
		<input
			type="text"
			aria-label="名前を変える"
			value={draft ?? project.name}
			onChange={(event) => setDraft(event.target.value)}
			onBlur={commit}
			onKeyDown={(event) => {
				// 日本語の変換を確定する Enter では閉じない
				if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
			}}
			className={cn('h-11 min-w-0 flex-1 truncate bg-transparent font-bold', className)}
		/>
	);
}
