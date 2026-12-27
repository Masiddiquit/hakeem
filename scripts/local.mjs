import './preview.mjs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(readFileSync('preview.html'));
}).listen(4180, '127.0.0.1', () => console.log('Open http://127.0.0.1:4180 for a temporary preview.'));
