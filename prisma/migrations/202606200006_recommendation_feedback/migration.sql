CREATE TYPE "FeedbackChoice" AS ENUM ('like', 'less', 'hide');
CREATE TABLE recommendation_feedback (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE ON UPDATE CASCADE,
  choice "FeedbackChoice" NOT NULL,
  PRIMARY KEY (user_id, game_id)
);
