/* Simulation truth is deliberately absent from controller_step's arguments. */
#include "scoring.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <inttypes.h>
#include <errno.h>
#ifdef LF_ENABLE_FPGA
#include "fpga_backend.h"
#endif

typedef struct { double x,y,h; } Pose;
typedef struct { double width,diameter,forward,pitch,height,max_speed,lag,bias,tape,gap,start,dt,timeout; unsigned seed; int baseline; } Config;
typedef struct { unsigned time_ms; int sensors[7]; int previous_left,previous_right; } Observation;
typedef struct { double width,forward,pitch,max_speed,dt; } ControllerConfig;
typedef struct { Pose estimate; double line_y; int initialized,recovering,found; unsigned id; } Controller;
typedef struct { int left,right,visible,decision; lf_input input; lf_result result, reference; Pose paths[3][LF_HORIZON]; } Command;
static const char *names[3]={"straight","left","right"};
static double clamp(double x,double lo,double hi){return x<lo?lo:x>hi?hi:x;}
static void move(Pose *p,double left,double right,double width,double dt){ double v=(left+right)/2,w=(right-left)/width; double mid=p->h+w*dt/2; p->x+=v*cos(mid)*dt;p->y+=v*sin(mid)*dt;p->h+=w*dt; }
static int16_t quantize(double mm){return (int16_t)clamp((double)lround(mm*256),-32768,32767);}
/* Only seven observations, timestamp, and past motor commands enter this API.
 * The estimated last-visible line is a local straight-line hypothesis, not track truth. */
static int controller_step(Controller *s,const ControllerConfig *cfg,const Observation *o,int baseline,lf_scorer scorer,void *context,Command *cmd){
    unsigned i,c; double weighted=0,total=0,omega=0,v=155;
    memset(cmd,0,sizeof(*cmd));
    move(&s->estimate,o->previous_left*cfg->max_speed/1000,o->previous_right*cfg->max_speed/1000,cfg->width,cfg->dt);
    for(i=0;i<7;i++){total+=o->sensors[i];weighted+=(3.0-i)*cfg->pitch*o->sensors[i];}
    cmd->visible=total>300;
    if(cmd->visible){
        double lateral=weighted/total;
        double observed_y=s->estimate.y+cfg->forward*sin(s->estimate.h)+lateral*cos(s->estimate.h);
        if(!s->recovering){s->line_y=observed_y;s->initialized=1;}
        omega=clamp(lateral*0.018,-0.65,0.65);
        if(s->recovering){s->found++;if(s->found>=8){s->recovering=0;s->line_y=observed_y;}}
    }else{
        s->recovering=1;s->found=0;cmd->decision=1;
        cmd->input.input_id=++s->id;
        for(c=0;c<3;c++){
            Pose p=s->estimate; double turn=c==1?0.38:c==2?-0.38:0;
            cmd->input.effort[c]=c==0?0:10000;
            for(i=0;i<LF_HORIZON;i++){
                move(&p,v-turn*cfg->width/2,v+turn*cfg->width/2,cfg->width,0.01);
                cmd->paths[c][i]=p;
                cmd->input.lateral[c][i]=quantize(p.y+cfg->forward*sin(p.h)-s->line_y);
            }
        }
        lf_score(&cmd->input,&cmd->reference,NULL);
        if(scorer(&cmd->input,&cmd->result,context))return -1;
        /* Reject a backend mismatch before using its winner as a command or index. */
        if(cmd->result.input_id!=cmd->reference.input_id){
            fprintf(stderr,"scorer parity mismatch input_id=%u field=input_id expected=%u actual=%u\n",cmd->input.input_id,cmd->reference.input_id,cmd->result.input_id);
            errno=EILSEQ;return -1;
        }
        if(cmd->result.winner!=cmd->reference.winner){
            fprintf(stderr,"scorer parity mismatch input_id=%u field=winner expected=%u actual=%u\n",cmd->input.input_id,cmd->reference.winner,cmd->result.winner);
            errno=EILSEQ;return -1;
        }
        for(c=0;c<3;c++)if(cmd->result.scores[c]!=cmd->reference.scores[c]){
            fprintf(stderr,"scorer parity mismatch input_id=%u candidate=%u expected=%"PRIu64" actual=%"PRIu64"\n",cmd->input.input_id,c,cmd->reference.scores[c],cmd->result.scores[c]);
            errno=EILSEQ;return -1;
        }
        omega=baseline?0:cmd->result.winner==1?0.38:cmd->result.winner==2?-0.38:0;
    }
    cmd->left=(int)lround(clamp((v-omega*cfg->width/2)*1000/cfg->max_speed,-1000,1000));
    cmd->right=(int)lround(clamp((v+omega*cfg->width/2)*1000/cfg->max_speed,-1000,1000));
    return 0;
}
static unsigned random32(unsigned *s){*s=*s*1664525u+1013904223u;return *s;}
static void sensors(const Config *c,Pose p,int out[7],unsigned *rng){unsigned i;for(i=0;i<7;i++){
    double side=(3.0-i)*c->pitch,x=p.x+c->forward*cos(p.h)-side*sin(p.h),y=p.y+c->forward*sin(p.h)+side*cos(p.h);
    double intensity=(x>=c->start&&x<c->start+c->gap)?0:clamp((c->tape/2+2-fabs(y))/4,0,1)*1000;
    int noise=(int)(random32(rng)%21)-10;
    out[i]=(int)clamp(lround(intensity)+noise,0,1000);
}}
static void pose(FILE *f,Pose p){fprintf(f,"{\"x_mm\":%.6f,\"y_mm\":%.6f,\"heading_rad\":%.8f}",p.x,p.y,p.h);}
static void prefix(FILE *f,const char *type,const char *id){fprintf(f,"{\"schema_version\":1,\"type\":\"%s\",\"run_id\":\"%s\"",type,id);}
static void event(FILE*f,const char*id,unsigned tick,unsigned ms,const char *name){prefix(f,"event",id);fprintf(f,",\"tick\":%u,\"time_ms\":%u,\"event\":\"%s\"}\n",tick,ms,name);}
static void decision(FILE*f,const char*id,unsigned tick,unsigned ms,const Command *cmd,int baseline,int hardware){unsigned c,i;
    prefix(f,"decision",id);fprintf(f,",\"tick\":%u,\"time_ms\":%u,\"input_id\":%u,\"candidates\":[",tick,ms,cmd->input.input_id);
    for(c=0;c<3;c++){if(c)fputc(',',f);fprintf(f,"{\"name\":\"%s\",\"points\":[",names[c]);for(i=0;i<LF_HORIZON;i++){if(i)fputc(',',f);fprintf(f,"{\"x_mm\":%.4f,\"y_mm\":%.4f}",cmd->paths[c][i].x,cmd->paths[c][i].y);}fprintf(f,"],\"score\":\"%"PRIu64"\"}",cmd->result.scores[c]);}
    fprintf(f,"],\"chosen_action\":\"%s\",\"arm_result\":{\"input_id\":%u,\"scores\":[\"%"PRIu64"\",\"%"PRIu64"\",\"%"PRIu64"\"],\"winner\":%u},\"fpga_result\":",names[baseline?0:cmd->result.winner],cmd->reference.input_id,cmd->reference.scores[0],cmd->reference.scores[1],cmd->reference.scores[2],cmd->reference.winner);
    if(hardware){int match=cmd->result.input_id==cmd->reference.input_id && cmd->result.winner==cmd->reference.winner;for(c=0;c<3;c++)if(cmd->result.scores[c]!=cmd->reference.scores[c])match=0;fprintf(f,"{\"input_id\":%u,\"scores\":[\"%"PRIu64"\",\"%"PRIu64"\",\"%"PRIu64"\"],\"winner\":%u},\"parity\":%s}\n",cmd->result.input_id,cmd->result.scores[0],cmd->result.scores[1],cmd->result.scores[2],cmd->result.winner,match?"true":"false");}
    else fprintf(f,"null,\"parity\":null}\n");
}
static int profile(Config *c,const char*path){char key[80],line[256];double v;FILE*f=fopen(path,"r");if(!f)return -1;
    while(fgets(line,sizeof(line),f)){if(line[0]=='#'||sscanf(line,"%79[^=]=%lf",key,&v)!=2)continue;
        if(!isfinite(v)){fprintf(stderr,"nonfinite profile value\n");fclose(f);return -1;}
#define FIELD(k,m) if(strcmp(key,k)==0){c->m=v;continue;}
        FIELD("wheel_track_mm",width) FIELD("wheel_diameter_mm",diameter) FIELD("sensor_forward_mm",forward) FIELD("sensor_pitch_mm",pitch) FIELD("sensor_height_mm",height) FIELD("max_speed_mm_s",max_speed) FIELD("motor_lag_s",lag) FIELD("right_motor_bias",bias) FIELD("tape_mm",tape) FIELD("gap_mm",gap) FIELD("gap_start_mm",start) FIELD("step_s",dt) FIELD("timeout_s",timeout)
#undef FIELD
        fprintf(stderr,"unknown profile key: %s\n",key);fclose(f);return -1;
    }fclose(f);return 0;
}
int main(int argc,char**argv){
    Config c={140,66,55,8,5,300,0.12,0.012,18,180,240,0.02,8,454,0};Controller state;ControllerConfig cfg;Pose truth={0,4,0};Command cmd;Observation obs;FILE*out=stdout,*bin=NULL,*expected=NULL;const char*id="success",*backend="portable_c";unsigned tick,rng;int previous_visible=1,saw_loss=0,success=0;double vl=0,vr=0;int j;lf_scorer scorer=lf_score;void *scorer_context=NULL;
#ifdef LF_ENABLE_FPGA
    lf_fpga_backend *hardware=NULL;
#endif
    memset(&state,0,sizeof(state));memset(&obs,0,sizeof(obs));state.estimate.y=4;
    for(j=1;j<argc;j++){
        if(!strcmp(argv[j],"--straight-only")){c.baseline=1;continue;}
        if(j+1==argc){fprintf(stderr,"missing option value\n");return 2;}
        if(!strcmp(argv[j],"--profile")){if(profile(&c,argv[++j])){perror("profile");return 2;}}
        else if(!strcmp(argv[j],"--output")){out=fopen(argv[++j],"w");if(!out){perror("output");return 2;}}
        else if(!strcmp(argv[j],"--run-id"))id=argv[++j];
        else if(!strcmp(argv[j],"--seed"))c.seed=(unsigned)strtoul(argv[++j],NULL,10);
        else if(!strcmp(argv[j],"--gap-mm"))c.gap=strtod(argv[++j],NULL);
        else if(!strcmp(argv[j],"--backend")){backend=argv[++j];if(strcmp(backend,"portable_c")&&strcmp(backend,"fpga")){fprintf(stderr,"unknown backend\n");return 2;}}
        else if(!strcmp(argv[j],"--inputs")){bin=fopen(argv[++j],"wb");if(!bin){perror("inputs");return 2;}}
        else if(!strcmp(argv[j],"--expected")){expected=fopen(argv[++j],"wb");if(!expected){perror("expected");return 2;}}
        else{fprintf(stderr,"unknown option %s\n",argv[j]);return 2;}
    }
    if(!strcmp(backend,"fpga")){
#ifdef LF_ENABLE_FPGA
        if(lf_fpga_open(&hardware)){perror("FPGA open");return 3;}
        scorer=lf_fpga_score;scorer_context=hardware;
#else
        fprintf(stderr,"FPGA backend requires target build with LF_ENABLE_FPGA\n");return 3;
#endif
    }
    if(!isfinite(c.gap)||!isfinite(c.width)||!isfinite(c.dt)||c.width<=0||c.diameter<=0||c.forward<=0||c.pitch<=0||c.max_speed<=155||c.lag<0||c.dt<0.001||c.dt>0.1||c.timeout<=0||c.timeout>120||c.gap<=0||c.tape<=0||fabs(c.bias)>0.5){fprintf(stderr,"invalid profile bounds\n");return 2;}
    cfg.width=c.width;cfg.forward=c.forward;cfg.pitch=c.pitch;cfg.max_speed=c.max_speed;cfg.dt=c.dt;rng=c.seed;
    prefix(out,"metadata",id);fprintf(out,",\"source\":\"simulation\",\"seed\":%u,\"step_ms\":%.3f,\"units\":{\"distance\":\"mm\",\"heading\":\"rad\",\"speed\":\"mm/s\",\"motor\":\"pwm[-1000,1000]\",\"sensor\":\"reflectance[0,1000]\"},\"vehicle\":{\"calibration\":\"assumed\",\"wheel_track_mm\":%.3f,\"wheel_diameter_mm\":%.3f,\"sensor_forward_mm\":%.3f,\"sensor_pitch_mm\":%.3f,\"sensor_height_mm\":%.3f,\"max_speed_mm_s\":%.3f,\"motor_lag_s\":%.4f,\"right_motor_bias\":%.5f},\"track\":{\"tape_mm\":%.3f,\"gap_start_mm\":%.3f,\"gap_mm\":%.3f,\"line_y_mm\":0},\"controller\":\"%s\",\"scorer_backend\":\"%s\",\"execution_arch\":\"%s\",\"arm_result_note\":\"protocol slot; execution_arch identifies actual CPU\"}\n",c.seed,c.dt*1000,c.width,c.diameter,c.forward,c.pitch,c.height,c.max_speed,c.lag,c.bias,c.tape,c.start,c.gap,c.baseline?"straight_only":"recovery",backend,
#if defined(__aarch64__) || defined(__arm__)
    "ARM"
#elif defined(__x86_64__)
    "x86_64"
#else
    "other"
#endif
    );
    for(tick=0;tick<(unsigned)ceil(c.timeout/c.dt);tick++){
        unsigned ms=(unsigned)lround(tick*c.dt*1000);obs.time_ms=ms;sensors(&c,truth,obs.sensors,&rng);
        if(controller_step(&state,&cfg,&obs,c.baseline,scorer,scorer_context,&cmd)){perror("scorer");return 3;}
        if(previous_visible&&!cmd.visible){event(out,id,tick,ms,"line_lost");saw_loss=1;}
        if(!previous_visible&&cmd.visible)event(out,id,tick,ms,"line_found");
        previous_visible=cmd.visible;
        if(cmd.decision){uint8_t ib[LF_INPUT_BYTES],ob[LF_RESULT_BYTES];decision(out,id,tick,ms,&cmd,c.baseline,strcmp(backend,"fpga")==0);lf_encode_input(ib,&cmd.input);lf_encode_result(ob,&cmd.result);if(bin&&fwrite(ib,1,sizeof ib,bin)!=sizeof ib)return 4;if(expected&&fwrite(ob,1,sizeof ob,expected)!=sizeof ob)return 4;}
        prefix(out,"tick",id);fprintf(out,",\"tick\":%u,\"time_ms\":%u,\"true_pose\":",tick,ms);pose(out,truth);fprintf(out,",\"estimated_pose\":");pose(out,state.estimate);fprintf(out,",\"sensors\":[");for(j=0;j<7;j++)fprintf(out,"%s%d",j?",":"",obs.sensors[j]);fprintf(out,"],\"line_visible\":%s,\"mode\":\"%s\",\"motor_commands\":{\"left\":%d,\"right\":%d},\"wheel_speeds\":{\"left\":%.6f,\"right\":%.6f}}\n",cmd.visible?"true":"false",state.recovering?"recovering":"tracking",cmd.left,cmd.right,vl,vr);
        if(saw_loss&&state.found>=8&&!state.recovering){success=1;break;}
        {double alpha=c.lag==0?1:1-exp(-c.dt/c.lag);vl+=alpha*(cmd.left*c.max_speed/1000-vl);vr+=alpha*(cmd.right*c.max_speed/1000*(1+c.bias)-vr);move(&truth,vl,vr,c.width,c.dt);}
        obs.previous_left=cmd.left;obs.previous_right=cmd.right;
    }
    if(!success)event(out,id,tick,(unsigned)lround(tick*c.dt*1000),"timeout");
    prefix(out,"outcome",id);fprintf(out,",\"success\":%s,\"reason\":\"%s\",\"reacquired_ticks\":%d,\"controller\":\"%s\",\"gap_mm\":%.3f}\n",success?"true":"false",success?"eight_consecutive_visible_ticks":"timeout",state.found,c.baseline?"straight_only":"recovery",c.gap);
    if(bin)fclose(bin);
    if(expected)fclose(expected);
    if(out!=stdout)fclose(out);
#ifdef LF_ENABLE_FPGA
    if(hardware)lf_fpga_close(hardware);
#endif
    return 0;
}
