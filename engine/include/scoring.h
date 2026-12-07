#ifndef LF_SCORING_H
#define LF_SCORING_H
#include <stdint.h>
#include <stddef.h>
#define LF_HORIZON 64
#define LF_INPUT_BYTES 400
#define LF_RESULT_BYTES 32
typedef struct { uint32_t input_id; uint32_t effort[3]; int16_t lateral[3][LF_HORIZON]; } lf_input;
typedef struct { uint32_t input_id; uint32_t winner; uint64_t scores[3]; } lf_result;
typedef int (*lf_scorer)(const lf_input *, lf_result *, void *);
int lf_score(const lf_input *input, lf_result *result, void *context);
void lf_encode_input(uint8_t out[LF_INPUT_BYTES], const lf_input *input);
void lf_decode_input(lf_input *input, const uint8_t in[LF_INPUT_BYTES]);
void lf_encode_result(uint8_t out[LF_RESULT_BYTES], const lf_result *result);
void lf_decode_result(lf_result *result, const uint8_t in[LF_RESULT_BYTES]);
#endif
