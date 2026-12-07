#include "scoring.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <limits.h>
static uint32_t rng = 0x4542026u;
static uint32_t random32(void) { rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5; return rng; }
static void emit(FILE *in, FILE *out, lf_input *x) {
    uint8_t a[LF_INPUT_BYTES], b[LF_RESULT_BYTES]; lf_result y;
    if (lf_score(x, &y, NULL)) exit(2);
    lf_encode_input(a, x); lf_encode_result(b, &y);
    if (fwrite(a,1,sizeof a,in)!=sizeof a || fwrite(b,1,sizeof b,out)!=sizeof b) exit(3);
}
int main(int argc, char **argv) {
    FILE *in, *out; lf_input x; unsigned n,c,i; char path[4096];
    if (argc != 2) return 1;
    snprintf(path,sizeof path,"%s/input.bin",argv[1]); in=fopen(path,"wb");
    snprintf(path,sizeof path,"%s/expected.bin",argv[1]); out=fopen(path,"wb");
    if (!in || !out) return 2;
    for(n=0;n<524;n++) {
        memset(&x,0,sizeof x); x.input_id=0xa0000000u+n;
        if(n==1) for(c=0;c<3;c++) for(i=0;i<64;i++) x.lateral[c][i]=INT16_MIN;
        if(n==2) for(c=0;c<3;c++) { x.effort[c]=UINT32_MAX; for(i=0;i<64;i++) x.lateral[c][i]=INT16_MAX; }
        if(n>=3 && n<=5) for(c=0;c<3;c++) x.effort[c]=(c==n-3)?0:123;
        if(n==6) { x.effort[0]=1; } /* candidates 1/2 tie: choose 1 */
        if(n==7) { x.effort[1]=1; } /* candidates 0/2 tie: choose 0 */
        if(n>=8 && n<=11) for(c=0;c<3;c++) for(i=0;i<64;i++) {
            /* estimated no-line extrapolation, independent of true track */
            int v=((int)i-32)*(int)(c+1)*(int)(n-7);
            x.lateral[c][i]=(int16_t)v; x.effort[c]=c*19;
        }
        if(n>=12) for(c=0;c<3;c++) { x.effort[c]=random32(); for(i=0;i<64;i++) {
            uint32_t u=random32()&65535u; x.lateral[c][i]=(int16_t)((int32_t)u-32768);
        }}
        emit(in,out,&x);
    }
    if(fclose(in) || fclose(out)) return 3;
    puts("524 C-reference records generated (seed 0x04542026)"); return 0;
}
