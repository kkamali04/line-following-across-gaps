#include "scoring.h"

int lf_score(const lf_input *in, lf_result *out, void *context) {
    unsigned c, i;
    (void)context;
    out->input_id = in->input_id;
    out->winner = 0;
    for (c = 0; c < 3; ++c) {
        uint64_t sum = in->effort[c];
        for (i = 0; i < LF_HORIZON; ++i) {
            int64_t value = in->lateral[c][i];
            sum += (uint64_t)(value * value);
        }
        out->scores[c] = sum;
        if (sum < out->scores[out->winner]) out->winner = c;
    }
    return 0;
}
static void put32(uint8_t *p, uint32_t v) { unsigned i; for(i=0;i<4;i++) p[i]=(uint8_t)(v>>(8*i)); }
static uint32_t get32(const uint8_t *p) { unsigned i; uint32_t v=0; for(i=0;i<4;i++) v|=(uint32_t)p[i]<<(8*i); return v; }
static void put64(uint8_t *p, uint64_t v) { unsigned i; for(i=0;i<8;i++) p[i]=(uint8_t)(v>>(8*i)); }
static uint64_t get64(const uint8_t *p) { unsigned i; uint64_t v=0; for(i=0;i<8;i++) v|=(uint64_t)p[i]<<(8*i); return v; }
void lf_encode_input(uint8_t out[LF_INPUT_BYTES], const lf_input *in) {
    unsigned c,i; put32(out,in->input_id);
    for(c=0;c<3;c++) { put32(out+4+4*c,in->effort[c]); for(i=0;i<LF_HORIZON;i++) {
        uint16_t v=(uint16_t)in->lateral[c][i]; unsigned o=16+128*c+2*i; out[o]=(uint8_t)v; out[o+1]=(uint8_t)(v>>8);
    }}
}
void lf_decode_input(lf_input *out,const uint8_t in[LF_INPUT_BYTES]) {
    unsigned c,i; out->input_id=get32(in);
    for(c=0;c<3;c++) { out->effort[c]=get32(in+4+4*c); for(i=0;i<LF_HORIZON;i++) {
        unsigned o=16+128*c+2*i; uint32_t v=(uint32_t)in[o]|((uint32_t)in[o+1]<<8);
        out->lateral[c][i]=(int16_t)(v<32768 ? (int32_t)v : (int32_t)v-65536);
    }}
}
void lf_encode_result(uint8_t out[LF_RESULT_BYTES],const lf_result *in) { unsigned c; put32(out,in->input_id); put32(out+4,in->winner); for(c=0;c<3;c++) put64(out+8+8*c,in->scores[c]); }
void lf_decode_result(lf_result *out,const uint8_t in[LF_RESULT_BYTES]) { unsigned c; out->input_id=get32(in); out->winner=get32(in+4); for(c=0;c<3;c++) out->scores[c]=get64(in+8+8*c); }
