import React, { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import Image from 'stremio/components/Image';
import MainNavBars from 'stremio/components/MainNavBars';
import { withCoreSuspender } from 'stremio/common/CoreSuspender';
import { detailsHref, genreLabel } from '../movies';
import useGlassPrefs from '../prefs';
import LetterboxdDialog from '../letterboxd/LetterboxdDialog';
import Hint from '../Hint';
import { formatDay, formatTime, listNames, plural } from './format';
import useYear from './useYear';
import styles from './YearPage.less';

const WALL = 12;
const ENOUGH = 3;

const renderNothing = () => null;

const YearPage = () => {
    const params = useParams();
    const wanted = /^\d{4}$/.test(params.year ?? '') ? Number(params.year) : null;
    const { year, years, summary, data, left, since, connected } = useYear(wanted);
    const [{ accent }] = useGlassPrefs();
    const [saving, setSaving] = useState<'busy' | 'failed' | null>(null);
    const [connecting, setConnecting] = useState(false);
    const closeDialog = useCallback(() => setConnecting(false), []);

    const onSave = async () => {
        if (summary === null || saving === 'busy') return;
        setSaving('busy');
        try {
            const { savePicture } = await import(/* webpackChunkName: "year-picture" */ 'stremio/glass/stats/picture');
            await savePicture(summary, year, accent);
            setSaving(null);
        } catch (error) {
            console.error('The picture of the year could not be made', error);
            setSaving('failed');
        }
    };

    if (summary === null || data === null) return <MainNavBars className={styles['page']} route={'year'} />;

    const { minutes, films, episodes, shows, genres, people, longest, best, posters, unmeasured } = summary;
    const count = films + shows;
    const little = count < ENOUGH;
    const most = genres[0]?.count ?? 1;
    const days = minutes / 60 / 24;

    const notes = [
        data.older > 0 ? `${data.older} ${plural(data.older, 'show was', 'shows were')} started in an earlier year. Stremio doesn't say how much of ${plural(data.older, 'it', 'them')} was watched in ${year}, so that time is missing here.` : null,
        unmeasured > 0 && left === 0 ? `The length of ${unmeasured} ${plural(unmeasured, 'film', 'films')} is not known, so ${plural(unmeasured, 'it is', 'they are')} not in the hours.` : null,
        connected && data.undated > 0 ? `${data.undated} ${plural(data.undated, 'film', 'films')} on Letterboxd ${plural(data.undated, 'has', 'have')} no date in the diary and ${plural(data.undated, 'is', 'are')} left out.` : null,
        since !== null ? `Single days are written down since ${formatDay(since)}, ${since.slice(0, 4)}. Before that, only the last day of each title is known.` : null,
        'Counted on this PC, from your Stremio library and Letterboxd. Genres and people are looked up in a public film catalog.',
    ].filter((note) => note !== null);

    return (
        <MainNavBars className={styles['page']} route={'year'}>
            <div className={styles['scroll']}>
                <div className={styles['content']}>
                    <div className={styles['bar']}>
                        <div className={styles['years']} role={'navigation'} aria-label={'Years'}>
                            {years.slice(0, 6).map((other) => (
                                <Button key={other} className={classNames(styles['year'], { [styles['on']]: other === year })} href={`#/your-year/${other}`} aria-current={other === year ? 'page' : undefined}>{other}</Button>
                            ))}
                        </div>
                        <Hint className={styles['how']}>{notes.map((note) => <span key={note} className={styles['note']}>{note}</span>)}</Hint>
                        {
                            !little ?
                                <Button className={styles['save']} role={'button'} disabled={saving === 'busy' || left > 0} onClick={onSave}>
                                    <Icon className={styles['icon']} name={'download'} />
                                    {saving === 'busy' ? 'Making the picture' : saving === 'failed' ? 'That failed, try again' : 'Save as a picture'}
                                </Button>
                                :
                                null
                        }
                    </div>

                    <div className={styles['grid']}>
                        <section className={classNames(styles['tile'], styles['hero'], { [styles['alone']]: little })}>
                            <div className={styles['wall']} aria-hidden={'true'}>
                                {Array.from({ length: posters.length > 0 ? WALL : 0 }, (_, index) => posters[index % posters.length]).map((poster, index) => (
                                    <div key={index} className={styles['cell']}><Image className={styles['image']} src={poster} alt={''} decoding={'async'} renderFallback={renderNothing} /></div>
                                ))}
                            </div>
                            <div className={styles['shade']} />
                            <div className={styles['words']}>
                                <h1 className={styles['title']}>Your {year} in movies</h1>
                                {
                                    little ?
                                        <React.Fragment>
                                            <div className={styles['big']}>Not much yet</div>
                                            <div className={styles['line']}>
                                                {
                                                    count === 0 ?
                                                        'This page fills up while you watch.'
                                                        :
                                                        `So far ${[films > 0 ? `${films} ${plural(films, 'film', 'films')}` : null, shows > 0 ? `${shows} ${plural(shows, 'show', 'shows')}` : null].filter(Boolean).join(' and ')}, ${formatTime(minutes)}.`
                                                }
                                            </div>
                                            {
                                                !connected ?
                                                    <Button className={styles['connect']} role={'button'} onClick={() => setConnecting(true)}>Connect Letterboxd</Button>
                                                    :
                                                    null
                                            }
                                        </React.Fragment>
                                        :
                                        <React.Fragment>
                                            <div className={styles['big']}>{formatTime(minutes)}</div>
                                            <div className={styles['line']}>
                                                {days >= 1 ? `That is ${days >= 10 ? Math.round(days) : Math.round(days * 10) / 10} ${plural(Math.round(days * 10) / 10, 'day', 'days')} and nights in front of the screen.` : 'Time well spent.'}
                                                {left > 0 ? ` Still looking up ${left} ${plural(left, 'title', 'titles')}.` : ''}
                                            </div>
                                        </React.Fragment>
                                }
                            </div>
                        </section>

                        {
                            !little ?
                                <React.Fragment>
                                    <section className={classNames(styles['tile'], styles['number'])}>
                                        <div className={styles['value']}>{films.toLocaleString()}</div>
                                        <div className={styles['label']}>{plural(films, 'film', 'films')} to the end</div>
                                    </section>
                                    <section className={classNames(styles['tile'], styles['number'])}>
                                        <div className={styles['value']}>{episodes.toLocaleString()}</div>
                                        <div className={styles['label']}>{plural(episodes, 'episode', 'episodes')}{shows > 0 ? ` of ${shows} ${plural(shows, 'show', 'shows')}` : ''}</div>
                                    </section>

                                    {
                                        genres.length > 0 ?
                                            <section className={classNames(styles['tile'], styles['third'])}>
                                                <h2 className={styles['heading']}>What you like</h2>
                                                <div className={styles['bars']}>
                                                    {genres.map(({ name, count }) => (
                                                        <div key={name} className={styles['bar-row']}>
                                                            <div className={styles['name']}>{genreLabel(name)}</div>
                                                            <div className={styles['track']}><div className={styles['fill']} style={{ width: `${count / most * 100}%` }} /></div>
                                                            <div className={styles['amount']}>{count}</div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </section>
                                            :
                                            null
                                    }
                                    {
                                        longest !== null ?
                                            <section className={classNames(styles['tile'], styles['third'])}>
                                                <h2 className={styles['heading']}>Your longest day</h2>
                                                <div className={styles['value']}>{formatTime(longest.minutes)}</div>
                                                <div className={styles['strong']}>{formatDay(longest.day)}</div>
                                                <div className={styles['label']}>{listNames(longest.titles)}</div>
                                            </section>
                                            :
                                            null
                                    }
                                    {
                                        people.length > 0 ?
                                            <section className={classNames(styles['tile'], styles['third'])}>
                                                <h2 className={styles['heading']}>People you kept meeting</h2>
                                                <div className={styles['people']}>
                                                    {people.map(({ name, count, job }) => (
                                                        <div key={name} className={styles['person']}>
                                                            <div className={styles['who']}>{name}</div>
                                                            <div className={styles['what']}>{job === 'director' ? 'directed' : 'played in'} {count}</div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </section>
                                            :
                                            null
                                    }

                                    <section className={classNames(styles['tile'], styles['wide'])}>
                                        <h2 className={styles['heading']}>Best rated by you</h2>
                                        {
                                            best.length > 0 ?
                                                <div className={styles['best']}>
                                                    {best.map(({ key, id, kind, name, rating, poster }) => (
                                                        <Button key={key} className={styles['film']} href={id ? detailsHref(kind, id) : undefined} title={name}>
                                                            <div className={styles['poster']}><Image className={styles['image']} src={poster ?? undefined} alt={''} decoding={'async'} renderFallback={() => <div className={styles['missing']}>{name}</div>} /></div>
                                                            <div className={styles['film-name']}>{name}</div>
                                                            <div className={styles['stars']}><Icon className={styles['icon']} name={'star'} />{rating}</div>
                                                        </Button>
                                                    ))}
                                                </div>
                                                :
                                                <div className={styles['ask']}>
                                                    <div className={styles['label']}>
                                                        {connected ? `There are no films from ${year} with three and a half stars or more in your diary.` : 'Your stars live on Letterboxd. Connect it, and your favorites of the year are here.'}
                                                    </div>
                                                    {!connected ? <Button className={styles['connect']} role={'button'} onClick={() => setConnecting(true)}>Connect Letterboxd</Button> : null}
                                                </div>
                                        }
                                    </section>
                                </React.Fragment>
                                :
                                null
                        }
                    </div>
                </div>
            </div>
            {connecting ? <LetterboxdDialog onClose={closeDialog} /> : null}
        </MainNavBars>
    );
};

export default withCoreSuspender(YearPage);
