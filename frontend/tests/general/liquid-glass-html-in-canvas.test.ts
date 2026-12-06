import { test } from '@playwright/test';
import { liquidGlassSuite } from '../utils/liquid-glass-suite';

test.use({ launchOptions: { args: ['--enable-blink-features=CanvasDrawElement'] } });

liquidGlassSuite({ name: 'html-in-canvas', dom: 'html-in-canvas', query: '' });
