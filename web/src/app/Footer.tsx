import { BookOpen } from 'lucide-react';

export function Footer() {
  return <footer className="site-footer">
    <div className="page-width footer-inner">
      <a className="footer-brand" href="#catalog" aria-label="Goulash, перейти к каталогу">goulash<span>.</span></a>
      <a className="footer-docs" href="/docs/"><BookOpen size={16} aria-hidden />Документация API</a>
      <p className="footer-credit">Выполнено <strong>Рашидом Серазетдиновым</strong> <span lang="en">AI Engineer</span></p>
    </div>
  </footer>;
}
