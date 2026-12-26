import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';

describe('App', () => {
	it('アプリ名とプロジェクト欄を日本語で表示する', () => {
		render(<App />);

		expect(screen.getByRole('heading', { level: 1, name: 'FlatScan Web' })).toBeInTheDocument();
		expect(screen.getByRole('heading', { level: 2, name: 'プロジェクト' })).toBeInTheDocument();
	});
});
