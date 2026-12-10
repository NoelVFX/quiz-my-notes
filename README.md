# Quiz My Notes

Upload your course notes or slides (PDF) and get a quiz built from them. Every answer shows the exact line in your notes it came from, with the page number.

Built at Supabase Builder Day, Toronto, 10 December 2026.

## How it plays

- **Confidence bets instead of speed points.** Lock in each answer at 1×, 2× or 3×. Right answers earn your bet, wrong ones lose it.
- **Live games.** Host a quiz on a big screen and everyone joins on their phone with a 4-letter code (or a QR code). The host screen shows how the room voted, a leaderboard after every question, and at the end, what the room missed, with the page in the notes to go back to.

## Built with Supabase

- **Storage:** uploaded notes, in a private bucket
- **Edge Functions:** quiz generation with OpenAI, with the source quote and page for every answer
- **Database:** quizzes, attempts and live games, with Row Level Security; database functions check a secret token for every live-game write and score answers on the server
- **Realtime:** pushes room, player and answer changes to the host screen and every phone
