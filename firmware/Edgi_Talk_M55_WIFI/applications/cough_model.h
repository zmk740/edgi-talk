#ifndef COUGH_MODEL_H
#define COUGH_MODEL_H

void cough_model_start(void);
int cough_model_feed_sample(float sample);
int cough_model_get_and_reset_count_10s(void);

#endif
