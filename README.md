# Lab Sheet

Turn lab photos (or a PDF of photos) into a print-ready sheet sized for your lab record.
Everything runs in the browser: no database, no account, nothing is uploaded.

## Run

    npm install
    npm run dev        # http://localhost:3000

## Deploy

Push to GitHub and import the repo in Vercel (or Netlify). No settings or environment variables needed.

## How sizing works

Pick Small (5 cm), Medium (7 cm) or Large (9 cm), or fine-tune with the slider. Photos are packed row by row,
centred, with a dashed cut guide around each one. "Same height" gives every photo the same height;
turn it off to size by longest side instead.
