/* Browser and native demo adapter. The original model and policy stay frozen. */
#include "rl/trend_env.c"
#include "rl/revision_rtl/selected_table.h"

static int demo_mode, demo_last_action;
static double demo_gap, demo_pre_step_x;

int demo_reset(unsigned seed, int track, double gap, double offset,
               double heading, double bias, int noise, int mode) {
    /* reject invalid controls before replacing the current simulation */
    if(track<0 || track>3 || mode<0 || mode>2 || !isfinite(gap) || gap<1 || gap>5000 ||
       !isfinite(offset) || fabs(offset)>40 || !isfinite(heading) || fabs(heading)>30 ||
       !isfinite(bias) || fabs(bias)>.3 || noise<0 || noise>200) return -1;
    demo_mode=mode; demo_gap=gap; demo_last_action=-1;
    trend_reset(seed,track,gap,offset,heading,bias,noise);
    demo_pre_step_x=rl_x();
    return 0;
}

int demo_step(void) {
    unsigned state, action;
    if(rl_done()) return 0;
    state=trend_state();
    action=demo_mode==0?lf_trend_action(selected_q,state):2;
    demo_last_action=(int)action;
    demo_pre_step_x=rl_x();
    trend_step((int)action,demo_mode==1);
    return 1;
}

double demo_scalar(int field) {
    switch(field){
    case 0:return rl_x(); case 1:return rl_y(); case 2:return rl_heading();
    case 3:return rl_left_speed(); case 4:return rl_right_speed();
    case 5:return rl_left_command(); case 6:return rl_right_command();
    case 7:return rl_ticks(); case 8:return rl_done(); case 9:return rl_success();
    case 10:return rl_success() && demo_pre_step_x>=240+demo_gap;
    case 11:return trend_state(); case 12:return demo_last_action;
    case 20:return rl_found(); case 21:return rl_recovering();
    default:return field>=13&&field<20?rl_sensor((unsigned)(field-13)):0;
    }
}

int demo_policy_action(unsigned state){return (int)lf_trend_action(selected_q,state);}

#ifdef DEMO_NATIVE_CLI
int main(int argc,char **argv){
    int i;
    if(argc!=9 || demo_reset((unsigned)strtoul(argv[1],NULL,10),atoi(argv[2]),
       strtod(argv[3],NULL),strtod(argv[4],NULL),strtod(argv[5],NULL),
       strtod(argv[6],NULL),atoi(argv[7]),atoi(argv[8]))) return 2;
    do {
        printf("[");
        for(i=0;i<22;i++)printf("%s%.17g",i?",":"",demo_scalar(i));
        puts("]");
    }while(demo_step());
    return 0;
}
#endif
