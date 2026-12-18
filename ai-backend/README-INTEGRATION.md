# CineMood AI backend

This folder preserves the AI team's Flask application, model files, notebook, and sample files. The React application calls:
- `POST /api/predict` with an `image` file field
- `POST /api/predict-voice` with an `audio` WAV file field

Both endpoints return an `emotions` array with `label`, `label_fa`, and `probability` (percentage).

## Windows setup

Use Python 3.11 or 3.12 in a virtual environment for best compatibility with TensorFlow and the model's original dependencies.

```powershell
cd ai-backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
python app.py
```

The API starts at `http://127.0.0.1:5000`. Keep this terminal open while using the web app. On the first prediction, TensorFlow loads the model and may take some time.

The frontend uses `VITE_EMOTION_API_BASE_URL`. Local development defaults to `http://127.0.0.1:5000` if the variable is blank. For a deployed frontend, deploy the API separately and set this variable to its HTTPS base URL before building.

## Notes

- The face model requires a detectable face in the uploaded image.
- The voice endpoint expects WAV. The frontend converts browser-recorded audio to WAV before upload.
- Model percentages are estimates, not clinical or definitive measurements of a person's emotional state.
- Do not expose this development server directly to the public internet without production hardening, request-size limits, and appropriate access controls.
