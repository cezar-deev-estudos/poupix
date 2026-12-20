'use client';

import React from 'react';

interface SimpleMarkdownProps {
  content: string;
}

function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={keyIdx++} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={keyIdx++} className="italic text-slate-300">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={keyIdx++}
          className="px-1.5 py-0.5 rounded bg-slate-800/90 text-indigo-300 font-mono text-[11px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

export const SimpleMarkdown: React.FC<SimpleMarkdownProps> = ({ content }) => {
  const lines = content.split('\n');

  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        const trimmed = line.trim();

        if (!trimmed) {
          return <div key={idx} className="h-1" />;
        }

        if (/^---+$/.test(trimmed)) {
          return <hr key={idx} className="border-slate-800 my-2" />;
        }

        const headingMatch = trimmed.match(/^(#{1,3})\s+(.*)$/);
        if (headingMatch) {
          const level = headingMatch[1].length;
          const text = headingMatch[2];
          return (
            <div
              key={idx}
              className={
                level === 1
                  ? 'text-sm font-semibold text-white pt-1'
                  : 'text-xs font-semibold text-indigo-300 pt-1.5'
              }
            >
              {renderInline(text)}
            </div>
          );
        }

        const bulletMatch = line.match(/^(\s*)[*-]\s+(.*)$/);
        if (bulletMatch) {
          const indent = bulletMatch[1].length >= 2;
          return (
            <div key={idx} className={`flex items-start gap-2 ${indent ? 'pl-4' : 'pl-1'}`}>
              <span className="text-indigo-400 mt-0.5 shrink-0">•</span>
              <span className="flex-1">{renderInline(bulletMatch[2])}</span>
            </div>
          );
        }

        const orderedMatch = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
        if (orderedMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-indigo-400 font-medium tabular-nums shrink-0">
                {orderedMatch[2]}.
              </span>
              <span className="flex-1">{renderInline(orderedMatch[3])}</span>
            </div>
          );
        }

        return <p key={idx}>{renderInline(trimmed)}</p>;
      })}
    </div>
  );
};
