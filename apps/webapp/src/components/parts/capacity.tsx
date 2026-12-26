import { useEffect, useState } from 'react';
import { formatBytes } from '@/lib/format';
import { type Capacity, getCapacity } from '@/storage/capacity';
import { CardTitle, Note, ProgressBar } from './controls';

export function CapacityInfo() {
	const [capacity, setCapacity] = useState<Capacity | null>();
	useEffect(() => {
		void getCapacity().then(setCapacity);
	}, []);
	return (
		<>
			<CardTitle>保存容量</CardTitle>
			{capacity && (
				<>
					<ProgressBar label="使っている容量" value={capacity.usage / capacity.quota} />
					<Note>
						{formatBytes(capacity.usage)} / {formatBytes(capacity.quota)}
					</Note>
				</>
			)}
			{capacity === null && <Note>このブラウザでは保存容量を調べられません。</Note>}
		</>
	);
}
