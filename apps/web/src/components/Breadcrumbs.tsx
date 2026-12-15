import type { BreadcrumbItem } from '@notebook/shared';

export interface BreadcrumbsProps {
  readonly items: readonly BreadcrumbItem[];
  readonly onNavigate: (pathname: string) => void;
}

export function Breadcrumbs({ items, onNavigate }: BreadcrumbsProps) {
  return (
    <nav className="breadcrumbs-nav" aria-label="Breadcrumb">
      <ol>
        <li>
          <a
            href="/"
            onClick={(event) => {
              event.preventDefault();
              onNavigate('/');
            }}
          >
            NoteBook
          </a>
        </li>
        {items.map((item, index) => {
          const isCurrent = index === items.length - 1;
          const href = `/${item.path}`;
          return (
            <li key={item.path}>
              <span className="breadcrumbs-sep" aria-hidden="true">
                /
              </span>
              {isCurrent ? (
                <span className="breadcrumbs-current" aria-current="page">
                  {item.label}
                </span>
              ) : (
                <a
                  href={href}
                  onClick={(event) => {
                    event.preventDefault();
                    onNavigate(href);
                  }}
                >
                  {item.label}
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
