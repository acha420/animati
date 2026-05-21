# Animati Studio

A Django-based frame-by-frame animation web app for PC browsers. It includes account registration/login, saved projects, a canvas animation editor, layers, onion skinning, timeline playback, drawing tools, image/video import, autosave, and video export.

## Run locally

```powershell
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8000
```

Open `http://127.0.0.1:8000/`.

## Features

- User registration, login, logout, and per-user saved projects
- Project dashboard with project creation and deletion
- Brush, eraser, line, rectangle, ellipse, fill, clear frame, and image import tools
- Lasso select with copy, paste, and drag-to-move selection support
- Timeline with add, duplicate, delete, previous, next, and playback controls
- Layer list with visibility, locking, renaming, and add layer support
- Onion skinning, grid overlay, zoom, brush size, opacity, smoothing, and FPS controls
- Load a project background image with cover, contain, stretch, and center fit modes
- Save/autosave to Django SQLite storage
- Save the full editable project to the user's device as a custom `.animatiV` file
- Load `.animatiV`, legacy `.animati`, JSON, MP4, WebM, and other browser-readable video files from the user's device
- Break loaded video files into editable animation frames at the project FPS
- Export the animation as MP4 when the browser supports it, with automatic WebM fallback
