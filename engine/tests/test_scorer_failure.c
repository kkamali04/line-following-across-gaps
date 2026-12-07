/* Exercise the actual controller with injected backend results, without MMIO. */
#define main simulator_program_main
#include "../src/simulator.c"
#undef main
#include <assert.h>

static int injected(const lf_input *input,lf_result *result,void *context){
    int mode=*(int*)context;
    if(mode==7){errno=EIO;return -1;}
    lf_score(input,result,NULL);
    if(mode==1)result->input_id++;
    if(mode==2)result->winner=3;
    if(mode==3)result->winner=(result->winner+1)%3;
    if(mode>=4 && mode<=6)result->scores[mode-4]^=UINT64_C(1)<<40;
    return 0;
}
int main(void){
    int mode,baseline;
    ControllerConfig cfg={140,55,8,300,0.02};
    Observation observation={20,{0,0,0,0,0,0,0},300,300};
    for(baseline=0;baseline<=1;baseline++)for(mode=0;mode<=7;mode++){
        Controller state;Command command;int result;
        memset(&state,0,sizeof state);state.initialized=1;
        memset(&command,0x5a,sizeof command);errno=0;
        result=controller_step(&state,&cfg,&observation,baseline,injected,&mode,&command);
        assert(command.decision==1);
        if(mode==0){assert(result==0);assert(command.left>0 && command.right>0);}
        else{
            assert(result!=0);
            assert(errno==(mode==7?EIO:EILSEQ));
            assert(command.left==0 && command.right==0);
        }
    }
    puts("PASS: good scorer, bad ID, invalid/incorrect winner, each bad score, callback error; both controllers fail before motor commands");
    return 0;
}
