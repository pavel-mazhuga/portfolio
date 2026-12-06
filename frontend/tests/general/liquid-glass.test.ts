import { liquidGlassFrostTest, liquidGlassSuite } from '../utils/liquid-glass-suite';

liquidGlassSuite({ name: 'fallback', dom: 'frost', query: '?lg=webgl' });
liquidGlassFrostTest();
