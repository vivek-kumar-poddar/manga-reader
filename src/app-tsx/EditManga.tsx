import { useEffect, useState } from 'react';
import { Modal } from '../ImportDialogs';
import Dropdown from '../Dropdown';
import { errorMessage, getManga, type Summary } from '../data';
import { desktopAPI } from '../tauriBridge';
import { thumbnail } from '../tauri-bridge/imageUtils';
import {
  chapterKey,
  chapterLabel,
  orderedChapterIndices,
  readTitleEdits,
  saveTitleEdits,
} from '../titleEdits';

type Chapter = { id?: string; name: string };

export function EditManga({ manga, close }: { manga: Summary; close: () => void }) {
  const [original] = useState(() => readTitleEdits(manga.id));
  const [title, setTitle] = useState(original.title ?? manga.title);
  const [file, setFile] = useState<File>();
  const [removeCover, setRemoveCover] = useState(false);
  const [chapters, setChapters] = useState<Chapter[]>();
  const [order, setOrder] = useState<number[]>([]);
  const [index, setIndex] = useState(0);
  const [names, setNames] = useState(original.names ?? {});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const active = chapters?.[index];
  const position = order.indexOf(index);

  useEffect(() => {
    let live = true;
    const request =
      desktopAPI.isDesktop && desktopAPI.sqliteGetMangaDetails
        ? desktopAPI.sqliteGetMangaDetails(manga.id)
        : getManga(manga.id);
    void request
      .then((saved) => {
        if (!live) return;
        if (!saved) throw new Error('This manga is unavailable.');
        const items = saved.chapters.map(({ id, name }) => ({ id, name }));
        setChapters(items);
        setOrder(orderedChapterIndices(items, original));
      })
      .catch((err) => {
        if (live) setError(errorMessage(err));
      });
    return () => {
      live = false;
    };
  }, [manga.id, original]);

  function move(delta: number) {
    const next = position + delta;
    if (next < 0 || next >= order.length) return;
    const reordered = [...order];
    [reordered[position], reordered[next]] = [reordered[next], reordered[position]];
    setOrder(reordered);
  }

  async function save() {
    if (!title.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      let cover = removeCover ? undefined : original.cover;
      if (file) {
        const image = await thumbnail(file);
        if (!image) throw new Error('Choose a supported image for the cover.');
        cover = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(image);
        });
      }
      const chapterNames = Object.fromEntries(
        Object.entries(names).flatMap(([key, name]) => (name.trim() ? [[key, name.trim()]] : [])),
      );
      saveTitleEdits(manga.id, {
        title: title.trim(),
        cover,
        names: chapterNames,
        order: chapters ? order.map((chapter) => chapterKey(chapters[chapter])) : original.order,
      });
      close();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) close();
      }}
      title="Edit manga"
    >
      <form
        className="organize-title-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label htmlFor="edit-manga-title">Title</label>
        <input
          id="edit-manga-title"
          type="text"
          required
          maxLength={300}
          value={title}
          onChange={(event) => setTitle(event.currentTarget.value)}
        />
        <label htmlFor="edit-manga-cover">Replacement cover</label>
        <input
          id="edit-manga-cover"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp"
          onChange={(event) => setFile(event.currentTarget.files?.[0])}
        />
        {original.cover && (
          <label>
            <input
              type="checkbox"
              checked={removeCover}
              onChange={(event) => setRemoveCover(event.currentTarget.checked)}
            />{' '}
            Use the imported cover
          </label>
        )}
        {active && (
          <>
            <label htmlFor="edit-manga-chapter">Chapter to edit</label>
            <Dropdown
              id="edit-manga-chapter"
              aria-label="Chapter to edit"
              value={index}
              onChange={(event) => setIndex(Number(event.target.value))}
            >
              {order.map((chapter) => (
                <option key={chapter} value={chapter}>
                  {chapterLabel(chapters![chapter], { names })}
                </option>
              ))}
            </Dropdown>
            <label htmlFor="edit-chapter-name">Chapter name</label>
            <input
              id="edit-chapter-name"
              type="text"
              maxLength={300}
              value={chapterLabel(active, { names })}
              onChange={(event) =>
                setNames({ ...names, [chapterKey(active)]: event.currentTarget.value })
              }
            />
            <div className="button-row">
              <button
                className="btn secondary"
                type="button"
                disabled={position <= 0}
                onClick={() => move(-1)}
              >
                Move earlier
              </button>
              <button
                className="btn secondary"
                type="button"
                disabled={position >= order.length - 1}
                onClick={() => move(1)}
              >
                Move later
              </button>
              <button
                className="btn secondary"
                type="button"
                onClick={() => setOrder(chapters!.map((_, i) => i))}
              >
                Use import order
              </button>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="button-row">
          <button type="submit" className="btn blue" disabled={saving}>
            Save changes
          </button>
        </div>
      </form>
    </Modal>
  );
}
